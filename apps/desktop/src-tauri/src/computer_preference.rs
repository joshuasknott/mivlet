//! Snapshot metadata only. Even an exact Instabox selection cannot authorize execution.
use serde::{Deserialize, Deserializer, Serialize};

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ComputerPreference {
    #[default]
    Legacy,
    Local,
    Instabox {
        #[serde(rename = "machineId")]
        machine_id: String,
        #[serde(rename = "connectionRevision")]
        connection_revision: u64,
    },
    Invalid,
}

impl ComputerPreference {
    pub fn legacy(&self) -> bool {
        matches!(self, Self::Legacy)
    }

    pub fn local(&self) -> bool {
        matches!(self, Self::Legacy | Self::Local)
    }
}

// Only omission invokes Default. Null, unknown tags and extra fields stay blocked
// across rewrites, without preserving arbitrary data from a malformed snapshot.
impl<'de> Deserialize<'de> for ComputerPreference {
    fn deserialize<D: Deserializer<'de>>(input: D) -> Result<Self, D::Error> {
        let value = serde_json::Value::deserialize(input)?;
        let Some(fields) = value.as_object() else {
            return Ok(Self::Invalid);
        };
        match value["kind"].as_str() {
            Some("local") if fields.len() == 1 => Ok(Self::Local),
            Some("instabox") if fields.len() == 3 => {
                let Some(id) = value["machineId"].as_str() else {
                    return Ok(Self::Invalid);
                };
                let Some(revision) = value["connectionRevision"].as_u64() else {
                    return Ok(Self::Invalid);
                };
                if !(3..=160).contains(&id.len())
                    || !id.as_bytes()[0].is_ascii_alphanumeric()
                    || !id
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"._:-".contains(&b))
                    || !(1..=9_007_199_254_740_991).contains(&revision)
                {
                    return Ok(Self::Invalid);
                }
                Ok(Self::Instabox {
                    machine_id: id.into(),
                    connection_revision: revision,
                })
            }
            _ => Ok(Self::Invalid),
        }
    }
}

// The draft also stored an invalid flag alongside a normalized local choice.
pub fn invalid_marker<'de, D: Deserializer<'de>>(input: D) -> Result<Option<String>, D::Error> {
    serde::de::IgnoredAny::deserialize(input)?;
    Ok(Some("invalid".into()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[derive(Deserialize, Serialize)]
    struct Record {
        #[serde(default, skip_serializing_if = "ComputerPreference::legacy")]
        computer: ComputerPreference,
    }

    #[test]
    fn omission_and_explicit_local_are_the_only_local_routes() {
        for value in [json!({}), json!({"computer":{"kind":"local"}})] {
            let record: Record = serde_json::from_value(value.clone()).unwrap();
            assert!(record.computer.local());
            assert_eq!(serde_json::to_value(record).unwrap(), value);
        }
    }

    #[test]
    fn exact_machine_and_revision_survive_without_authority() {
        let value = json!({"kind":"instabox","machineId":"vm-123","connectionRevision":7});
        let route: ComputerPreference = serde_json::from_value(value.clone()).unwrap();
        assert!(!route.local());
        assert_eq!(serde_json::to_value(route).unwrap(), value);
    }

    #[test]
    fn malformed_and_foreign_bindings_stay_blocked_after_rewrite() {
        for value in [
            json!(null),
            json!({"kind":"legacy"}),
            json!({"kind":"local","host":"other"}),
            json!({"kind":"instabox","machineId":"vm-123","connectionRevision":0}),
            json!({"kind":"instabox","machineId":"vm-123","connectionRevision":9007199254740992u64}),
            json!({"kind":"instabox","machineId":"bad id","connectionRevision":1}),
        ] {
            let record: Record = serde_json::from_value(json!({"computer":value})).unwrap();
            assert_eq!(record.computer, ComputerPreference::Invalid);
            let saved = serde_json::to_value(record).unwrap();
            assert_eq!(saved, json!({"computer":{"kind":"invalid"}}));
            assert!(!serde_json::from_value::<Record>(saved)
                .unwrap()
                .computer
                .local());
        }
    }
}
