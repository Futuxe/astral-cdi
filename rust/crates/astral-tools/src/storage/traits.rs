// Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
//! MemoryBackend trait for all storage backends.

use openjarvis_core::{AstralError, RetrievalResult};
use serde_json::Value;

pub trait MemoryBackend: Send + Sync {
    fn backend_id(&self) -> &str;
    fn store(
        &self,
        content: &str,
        source: &str,
        metadata: Option<&Value>,
    ) -> Result<String, AstralError>;
    fn retrieve(
        &self,
        query: &str,
        top_k: usize,
    ) -> Result<Vec<RetrievalResult>, AstralError>;
    fn delete(&self, doc_id: &str) -> Result<bool, AstralError>;
    fn clear(&self) -> Result<(), AstralError>;
    fn count(&self) -> Result<usize, AstralError>;
}
