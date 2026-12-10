use crate::ast::{Enum, EnumVariant, Field, Item, Schema, Struct, Type};

pub fn constructor_cid_with_schema(item: &Struct, schema: &Schema) -> String {
    let hash = blake3::hash(canonical_form_with_schema(item, schema).as_bytes());
    hash.to_hex()[..16].to_owned()
}

pub fn canonical_form_with_schema(item: &Struct, schema: &Schema) -> String {
    let fields = item
        .fields
        .iter()
        .map(|field| field_canonical_with_schema(field, schema))
        .collect::<Vec<_>>()
        .join("|");
    format!("{}|{}", item.name, fields)
}

pub fn variant_cid_with_schema(item: &Enum, variant: &EnumVariant, schema: &Schema) -> String {
    let fields = variant
        .fields
        .iter()
        .map(|field| field_canonical_with_schema(field, schema))
        .collect::<Vec<_>>()
        .join("|");
    let canonical = format!("{}|{}|{}", item.name, variant.name, fields);
    blake3::hash(canonical.as_bytes()).to_hex()[..16].to_owned()
}

fn field_canonical_with_schema(field: &Field, schema: &Schema) -> String {
    let guard = field
        .guard
        .as_deref()
        .map(|g| format!("[{}]", g.rsplit('.').next().unwrap_or(g)))
        .unwrap_or_default();
    let exact_len = field
        .exact_len
        .map(|length| format!("{{exact_len={length}}}"))
        .unwrap_or_default();
    format!(
        "{guard}{}:{}{}",
        field.name,
        type_canonical_with_schema(&field.ty, schema, &mut Vec::new()),
        exact_len
    )
}

fn type_canonical_with_schema(ty: &Type, schema: &Schema, visiting: &mut Vec<String>) -> String {
    match ty {
        Type::Primitive(name) => {
            let Some(Item::Alias(alias)) = schema
                .items
                .iter()
                .find(|item| matches!(item, Item::Alias(alias) if alias.name == *name))
            else {
                return name.clone();
            };
            if visiting.iter().any(|current| current == name) {
                return name.clone();
            }
            visiting.push(name.clone());
            let constraint = alias
                .exact_len
                .map(|n| format!("{{exact_len={n}}}"))
                .unwrap_or_default();
            let result = format!(
                "{}{}",
                type_canonical_with_schema(&alias.ty, schema, visiting),
                constraint
            );
            visiting.pop();
            result
        }
        Type::FixedBytes(length) => format!("bytes[{length}]"),
        Type::Optional(item) => format!(
            "Optional<{}>",
            type_canonical_with_schema(item, schema, visiting)
        ),
        Type::Vec(item) => format!(
            "Vec<{}>",
            type_canonical_with_schema(item, schema, visiting)
        ),
        Type::Map(key, value) => format!(
            "Map<{},{}>",
            type_canonical_with_schema(key, schema, visiting),
            type_canonical_with_schema(value, schema, visiting)
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{ast::Item, parse_schema};

    fn last_struct_cid(source: &str) -> String {
        let schema = parse_schema(source).unwrap();
        let Item::Struct(item) = schema.items.last().unwrap() else {
            panic!("expected struct");
        };
        constructor_cid_with_schema(item, &schema)
    }

    #[test]
    fn alias_does_not_change_cid_because_it_is_transparent_on_the_wire() {
        let with_alias = last_struct_cid(
            "#[version(1)] type Token = bytes[16]; struct Session { token: Token, }",
        );
        let inline = last_struct_cid("#[version(1)] struct Session { token: bytes[16], }");
        assert_eq!(with_alias, inline);
    }

    #[test]
    fn alias_name_is_not_part_of_the_cid() {
        let first =
            last_struct_cid("#[version(1)] type Count = u64; struct Stats { total: Count, }");
        let second =
            last_struct_cid("#[version(1)] type Total = u64; struct Stats { total: Total, }");
        assert_eq!(first, second);
        let plain = last_struct_cid("#[version(1)] struct Stats { total: u64, }");
        assert_eq!(first, plain);
    }
}
