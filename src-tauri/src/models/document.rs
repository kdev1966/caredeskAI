use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Document {
    pub id: i64,
    pub patient_id: i64,
    pub consultation_id: Option<i64>,
    #[serde(rename = "type")]
    pub doc_type: String,
    pub file_name: String,
    pub file_path: String,
    pub created_by: i64,
    pub created_at: String,
    pub patient_name: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateDocument {
    pub patient_id: i64,
    pub consultation_id: Option<i64>,
    pub doc_type: String,
    pub file_name: String,
    pub file_path: String,
    pub created_by: i64,
}
