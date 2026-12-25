using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Moq;
using POSSystem.Data;
using POSSystem.Hubs;
using POSSystem.Interfaces;
using POSSystem.Models;
using POSSystem.Repositories;
using POSSystem.Services;
using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Xunit;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Logging;

namespace RestaurantPOS.Tests
{
    public class OrderServiceTests
    {
        [Fact]
        public async Task CreateOrder_GeneratesTokenNumberAndSendsSignalRMessage()
        {
            // Arrange
            var options = new DbContextOptionsBuilder<AppDbContext>()
                .UseInMemoryDatabase(databaseName: Guid.NewGuid().ToString())
                .Options;

            var mockOrderRepository = new Mock<IOrderRepository>();
            var mockHubContext = new Mock<IHubContext<OrderHub>>();
            var mockClients = new Mock<IHubClients>();
            var mockClientProxy = new Mock<IClientProxy>();
            mockClients.Setup(c => c.All).Returns(mockClientProxy.Object);
            mockClients.Setup(c => c.Group(It.IsAny<string>())).Returns(mockClientProxy.Object);
            mockHubContext.Setup(h => h.Clients).Returns(mockClients.Object);

            using (var context = new AppDbContext(options))
            {
                context.RestaurantTables.Add(new RestaurantTable { Id = 1, TableNumber = "1", QRCodeString = "table-1-qr" });
                context.MenuItems.AddRange(
                    new MenuItem { Id = 1, Name = "Test Burger", Price = 10, Category = "Main" }
                );
                context.SaveChanges();
            }

            using (var context = new AppDbContext(options))
            {
                var orderService = new OrderService(mockOrderRepository.Object, context, mockHubContext.Object);

                var orderRequest = new OrderRequest
                {
                    Table = 1,
                    Items = new List<OrderItemRequest>
                    {
                        new OrderItemRequest { MenuItemId = 1, Quantity = 1 }
                    }
                };

                // Act
                var order = await orderService.CreateOrder(orderRequest);

                // Assert
                Assert.Equal(1, order.TokenNumber); // tokens restart at 1 each business day
                mockClientProxy.Verify(c => c.SendCoreAsync("ReceiveNewOrder", It.IsAny<object[]>(), default), Times.Once);
            }
        }

        [Fact]
        public async Task UpdateOrderStatus_SendsOrderStatusChanged()
        {
            // Arrange
            var options = new DbContextOptionsBuilder<AppDbContext>()
                .UseInMemoryDatabase(databaseName: Guid.NewGuid().ToString())
                .Options;

            var mockOrderRepository = new Mock<IOrderRepository>();
            var mockHubContext = new Mock<IHubContext<OrderHub>>();
            var mockClients = new Mock<IHubClients>();
            var mockClientProxy = new Mock<IClientProxy>();
            mockClients.Setup(c => c.All).Returns(mockClientProxy.Object);
            mockClients.Setup(c => c.Group(It.IsAny<string>())).Returns(mockClientProxy.Object);
            mockHubContext.Setup(h => h.Clients).Returns(mockClients.Object);

            using (var context = new AppDbContext(options))
            {
                context.KitchenOrders.Add(new KitchenOrder { Id = 1, TokenNumber = 101, Status = OrderStatus.Received });
                context.SaveChanges();
            }

            using (var context = new AppDbContext(options))
            {
                var orderService = new OrderService(mockOrderRepository.Object, context, mockHubContext.Object);

                // Act
                await orderService.UpdateOrderStatus(1, OrderStatus.Ready);

                // Assert
                mockClientProxy.Verify(c => c.SendCoreAsync("OrderStatusChanged", It.IsAny<object[]>(), default), Times.Once);
            }
        }

        // KBACK1 (owner, 24 Dec 2026): Ready pressed by mistake goes back to Preparing; food that was served does not come back.
        [Fact]
        public async Task A_ready_order_goes_back_to_preparing_and_a_served_one_does_not()
        {
            var options = new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
            var clients = new Mock<IHubClients>();
            clients.Setup(c => c.Group(It.IsAny<string>())).Returns(new Mock<IClientProxy>().Object);
            var hub = new Mock<IHubContext<OrderHub>>();
            hub.Setup(h => h.Clients).Returns(clients.Object);
            var started = new DateTime(2026, 12, 24, 10, 0, 0, DateTimeKind.Utc);
            using var context = new AppDbContext(options);
            context.KitchenOrders.Add(new KitchenOrder { Id = 1, TokenNumber = 1, Status = OrderStatus.Ready, PreparingAt = started, ReadyAt = started.AddMinutes(5) });
            context.KitchenOrders.Add(new KitchenOrder { Id = 2, TokenNumber = 2, Status = OrderStatus.Served });
            context.SaveChanges();
            var service = new OrderService(new Mock<IOrderRepository>().Object, context, hub.Object);

            await service.UpdateOrderStatus(1, OrderStatus.Preparing);
            var order = context.KitchenOrders.Single(o => o.Id == 1);
            Assert.Equal(OrderStatus.Preparing, order.Status);
            Assert.Null(order.ReadyAt);
            Assert.Equal(started, order.PreparingAt);
            await service.UpdateOrderStatus(1, OrderStatus.Ready);
            Assert.NotNull(context.KitchenOrders.Single(o => o.Id == 1).ReadyAt);
            await Assert.ThrowsAsync<InvalidOperationException>(() => service.UpdateOrderStatus(2, OrderStatus.Preparing));
        }

        [Fact]
        public async Task UpdateOrderStatus_InvalidTransition_Throws()
        {
            // Arrange
            var options = new DbContextOptionsBuilder<AppDbContext>()
                .UseInMemoryDatabase(databaseName: Guid.NewGuid().ToString())
                .Options;

            var mockOrderRepository = new Mock<IOrderRepository>();
            var mockHubContext = new Mock<IHubContext<OrderHub>>();
            var mockClients = new Mock<IHubClients>();
            var mockClientProxy = new Mock<IClientProxy>();
            mockClients.Setup(c => c.All).Returns(mockClientProxy.Object);
            mockClients.Setup(c => c.Group(It.IsAny<string>())).Returns(mockClientProxy.Object);
            mockHubContext.Setup(h => h.Clients).Returns(mockClients.Object);

            using (var context = new AppDbContext(options))
            {
                context.KitchenOrders.Add(new KitchenOrder { Id = 1, TokenNumber = 101, Status = OrderStatus.Completed });
                context.SaveChanges();
            }

            using (var context = new AppDbContext(options))
            {
                var orderService = new OrderService(mockOrderRepository.Object, context, mockHubContext.Object);

                // Act & Assert
                await Assert.ThrowsAsync<InvalidOperationException>(() => orderService.UpdateOrderStatus(1, OrderStatus.Preparing));
            }
        }

        [Fact]
        public async Task CreateOrder_SameClientOrderId_ReturnsSameOrder()
        {
            // Arrange
            var options = new DbContextOptionsBuilder<AppDbContext>()
                .UseInMemoryDatabase(databaseName: Guid.NewGuid().ToString())
                .Options;

            var mockHubContext = new Mock<IHubContext<OrderHub>>();
            var mockClients = new Mock<IHubClients>();
            var mockClientProxy = new Mock<IClientProxy>();
            mockClients.Setup(c => c.All).Returns(mockClientProxy.Object);
            mockClients.Setup(c => c.Group(It.IsAny<string>())).Returns(mockClientProxy.Object);
            mockHubContext.Setup(h => h.Clients).Returns(mockClients.Object);

            using (var context = new AppDbContext(options))
            {
                context.RestaurantTables.Add(new RestaurantTable { Id = 1, TableNumber = "1", QRCodeString = "table-1-qr" });
                context.MenuItems.AddRange(
                    new MenuItem { Id = 1, Name = "Burger", Price = 10, Category = "Main" }
                );
                context.SaveChanges();
            }

            using (var context = new AppDbContext(options))
            {
                var orderRepository = new OrderRepository(context);
                var orderService = new OrderService(orderRepository, context, mockHubContext.Object);

                var orderRequest = new OrderRequest
                {
                    Table = 1,
                    ClientOrderId = Guid.NewGuid(),
                    Items = new List<OrderItemRequest>
                    {
                        new OrderItemRequest { MenuItemId = 1, Quantity = 1 }
                    }
                };

                // Act
                var firstOrder = await orderService.CreateOrder(orderRequest);
                var secondOrder = await orderService.CreateOrder(orderRequest);

                // Assert
                Assert.Equal(firstOrder.Id, secondOrder.Id);
                Assert.Equal(1, context.KitchenOrders.Count());
            }
        }
    }
}
