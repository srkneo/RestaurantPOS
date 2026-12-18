using System.Linq;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.EntityFrameworkCore.Migrations.Operations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure.Internal;
using Npgsql.EntityFrameworkCore.PostgreSQL.Migrations;

// The Npgsql migration generator takes its options through an internal interface; this is the documented way to extend it.
#pragma warning disable EF1001

namespace POSSystem.Data
{
    public partial class AppDbContext
    {
        // M4: on PostgreSQL, migrations use SchemaMoveSqlGenerator so a down migration really moves tables back to public.
        protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder)
        {
            if (optionsBuilder.Options.Extensions.Any(e => e is NpgsqlOptionsExtension))
                optionsBuilder.ReplaceService<IMigrationsSqlGenerator, SchemaMoveSqlGenerator>();
        }
    }

    // A down migration of an M4 schema move says "no schema" for the old place of a table (EF has no default schema here),
    // and Npgsql leaves a table where it is when the new schema is empty. No schema means public, so move it there.
    public class SchemaMoveSqlGenerator : NpgsqlMigrationsSqlGenerator
    {
        public SchemaMoveSqlGenerator(MigrationsSqlGeneratorDependencies dependencies, INpgsqlSingletonOptions npgsqlSingletonOptions)
            : base(dependencies, npgsqlSingletonOptions)
        {
        }

        protected override void Generate(RenameTableOperation operation, IModel? model, MigrationCommandListBuilder builder)
        {
            if (operation.NewSchema == null && operation.Schema != null && operation.Schema != "public")
                operation.NewSchema = "public";
            base.Generate(operation, model, builder);
        }
    }
}
#pragma warning restore EF1001
