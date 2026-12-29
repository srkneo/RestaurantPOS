// What a new shop on the phone can start with: usual Indian items at usual prices, the same as the demo menus of the server (DemoMenus.cs).
// Kinds of shops that sell by weight (fruit, sweets, dairy) come with weighed items (OFFA7). [category, name, price, veg]
export const STARTER_MENUS = {
  'tea-stall': [['Tea', 'Cutting Chai', 10], ['Tea', 'Masala Chai', 15], ['Coffee', 'Filter Coffee', 25], ['Coffee', 'Cold Coffee', 60], ['Snacks', 'Bun Maska', 30], ['Snacks', 'Khari Biscuit', 20]],
  'takeaway-counter': [['Snacks', 'Vada Pav', 25], ['Snacks', 'Samosa', 20], ['Snacks', 'Dabeli', 30], ['Meals', 'Pav Bhaji', 110], ['Drinks', 'Masala Tea', 20], ['Drinks', 'Cold Drink', 40]],
  'food-truck': [['Burgers', 'Veg Burger', 80], ['Burgers', 'Paneer Tikka Burger', 120], ['Wraps', 'Veg Frankie', 70], ['Wraps', 'Chicken Frankie', 110, false], ['Sides', 'Masala Fries', 90], ['Drinks', 'Lemon Iced Tea', 50]],
  'juice-bar': [['Juices', 'Orange Juice', 80], ['Juices', 'Watermelon Juice', 60], ['Juices', 'Mosambi Juice', 70], ['Shakes', 'Mango Shake', 100], ['Shakes', 'Banana Shake', 80], ['Coolers', 'Lemon Soda', 40]],
  'ice-cream-parlour': [['Cups', 'Vanilla Cup', 40], ['Cups', 'Kesar Pista Cup', 60], ['Cones', 'Chocolate Cone', 50], ['Cones', 'Butterscotch Cone', 50], ['Sundaes', 'Hot Chocolate Fudge', 150], ['Family Packs', 'Rajbhog Family Pack', 220]],
  'pan-shop': [['Pan', 'Meetha Pan', 30], ['Pan', 'Chocolate Pan', 50], ['Pan', 'Fire Pan', 70], ['Mukhwas', 'Mukhwas Pack', 40], ['Drinks', 'Cold Drink', 40], ['Drinks', 'Soda', 20]],
  cafe: [['Coffee', 'Cappuccino', 120], ['Coffee', 'Cold Coffee', 140], ['Tea', 'Masala Tea', 40], ['Snacks', 'Veg Sandwich', 110], ['Snacks', 'Cheese Garlic Bread', 130], ['Desserts', 'Chocolate Brownie', 90]],
  restaurant: [['Thali', 'Gujarati Thali', 220], ['Thali', 'Kathiyawadi Thali', 260], ['Snacks', 'Khaman Dhokla', 60], ['Snacks', 'Samosa', 25], ['Snacks', 'Pav Bhaji', 120], ['Drinks', 'Masala Tea', 20], ['Drinks', 'Chaas', 30], ['Drinks', 'Sweet Lassi', 50], ['Sweets', 'Gulab Jamun', 40]],
};
