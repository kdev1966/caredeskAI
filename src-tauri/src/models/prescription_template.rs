use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PrescriptionTemplate {
    pub id: i64,
    pub name: String,
    pub content: String,
    pub doctor_id: i64,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreatePrescriptionTemplate {
    pub name: String,
    pub content: String,
    pub doctor_id: i64,
}
