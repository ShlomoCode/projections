using System.Collections;
using System.Globalization;
using System.Text.Json;
using Projections.Dotnet.Facts;

namespace Projections.Dotnet;

/// <summary>The facts of a service collection (`di.`) and of a relational model (`efcore.`), for the C# libraries.</summary>
internal static partial class Composition
{
    /// <summary>The `di.registration` and `di.type` facts of a service collection.</summary>
    private static IEnumerable<object> GatherServices(IEnumerable services) =>
        throw new NotSupportedException("The helper doesn't gather service facts yet");

    /// <summary>
    /// The `efcore.` facts of a DbContext's or IModel's relational model: each value as <see cref="Schema"/> draws it,
    /// so the EfCore library's Defaults draw the same extraction from them.
    /// </summary>
    private static List<object> GatherSchema(object value)
    {
        var relationalModel = RelationalModel(value);
        object? Table(object table, string name) => Get(table, Metadata + "ITable", name);
        object? Column(object column, string name) => Get(column, Metadata + "IColumn", name);
        object? Index(object index, string name) => Get(index, Metadata + "ITableIndex", name);
        object? ForeignKey(object key, string name) => Get(key, Metadata + "IForeignKeyConstraint", name);
        object? Check(object check, string name) => Get(check, Metadata + "ICheckConstraint", name);

        var facts = new List<object>();
        foreach (var table in Items(Get(relationalModel, Metadata + "IRelationalModel", "Tables")))
        {
            var id = TableId(table);
            facts.Add(new EfCoreTable
            {
                Id = id,
                Name = Name(table, "ITable"),
                Schema = (string?)Table(table, "Schema"),
                Comment = (string?)Table(table, "Comment"),
            });
            foreach (var column in Items(Table(table, "Columns")))
            {
                var name = Name(column, "IColumn");
                facts.Add(new EfCoreColumn
                {
                    Id = ColumnId(table, name),
                    Table = id,
                    Name = name,
                    StoreType = (string)Column(column, "StoreType")!,
                    Nullable = (bool)Column(column, "IsNullable")!,
                    MaxLength = Integer(Column(column, "MaxLength")),
                    Precision = Integer(Column(column, "Precision")),
                    Scale = Integer(Column(column, "Scale")),
                    Unicode = (bool?)Column(column, "IsUnicode"),
                    FixedLength = (bool?)Column(column, "IsFixedLength"),
                    DefaultValue = DefaultValue(column),
                    DefaultValueSql = (string?)Column(column, "DefaultValueSql"),
                    ComputedColumnSql = (string?)Column(column, "ComputedColumnSql"),
                    Stored = (bool?)Column(column, "IsStored"),
                    Collation = (string?)Column(column, "Collation"),
                    Comment = (string?)Column(column, "Comment"),
                    ValueGeneration = [.. ValueGeneration(column)],
                });
            }
            var primaryKey = Table(table, "PrimaryKey");
            foreach (var constraint in Items(Table(table, "UniqueConstraints")))
            {
                var name = Name(constraint, "IUniqueConstraint");
                facts.Add(new EfCoreKey
                {
                    Id = id + ":key:" + JsonSerializer.Serialize(name),
                    Table = id,
                    Name = name,
                    Primary = ReferenceEquals(constraint, primaryKey),
                    Columns = [.. ColumnNames(constraint, "IUniqueConstraint")],
                });
            }
            foreach (var index in Items(Table(table, "Indexes")))
            {
                var name = Name(index, "ITableIndex");
                facts.Add(new EfCoreIndex
                {
                    Id = id + ":index:" + JsonSerializer.Serialize(name),
                    Table = id,
                    Name = name,
                    Columns = [.. ColumnNames(index, "ITableIndex")],
                    Unique = (bool)Index(index, "IsUnique")!,
                    Filter = (string?)Index(index, "Filter"),
                    Descending = Read(index, IndexDescending) is IEnumerable<bool> descending ? [.. descending] : null,
                });
            }
            foreach (var check in Items(Table(table, "CheckConstraints")))
            {
                var name = (string)Check(check, "Name")!;
                facts.Add(new EfCoreCheckConstraint
                {
                    Id = id + ":check:" + JsonSerializer.Serialize(name),
                    Table = id,
                    Name = name,
                    Sql = (string?)Check(check, "Sql"),
                });
            }
            foreach (var foreignKey in Items(Table(table, "ForeignKeyConstraints")))
            {
                var name = Name(foreignKey, "IForeignKeyConstraint");
                facts.Add(new EfCoreForeignKey
                {
                    Id = id + ":foreign-key:" + JsonSerializer.Serialize(name),
                    Table = id,
                    Name = name,
                    PrincipalTable = TableId(ForeignKey(foreignKey, "PrincipalTable")!),
                    Columns = [.. ColumnNames(foreignKey, "IForeignKeyConstraint")],
                    PrincipalColumns = [.. Items(ForeignKey(foreignKey, "PrincipalColumns")).Select(column => Name(column, "IColumn"))],
                    OnDelete = ForeignKey(foreignKey, "OnDeleteAction")!.ToString()!,
                });
            }
        }
        return facts;
    }

    /// <summary>A facet EF Core reads as an `int?`, as the fact's integer.</summary>
    private static long? Integer(object? value) => value is null ? null : Convert.ToInt64(value, CultureInfo.InvariantCulture);
}
