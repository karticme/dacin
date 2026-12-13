//! What uploads and downloads have in common: progress, status events and cancelling.

use crate::types::{FileItem, TelegramService, TelegramState};
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use tauri::ipc::Channel;
use tauri::State;
use tokio::sync::Notify;
use uuid::Uuid;

#[derive(Clone, Serialize)]
pub(crate) struct TransferEvent {
    id: String,
    name: String,
    size: u64,
    #[serde(flatten)]
    state: TransferState,
}

#[derive(Clone, Serialize)]
#[serde(tag = "status", rename_all = "lowercase")]
pub(crate) enum TransferState {
    Queued,
    Running {
        percent: u8,
    },
    Done {
        /// The new item, after an upload.
        #[serde(skip_serializing_if = "Option::is_none")]
        item: Option<FileItem>,
    },
    Cancelled,
    Failed {
        error: String,
    },
}

/// Counts transferred bytes and reports every new percentage of `total`, from 0.
pub(super) struct Progress<F> {
    total: u64,
    pub done: u64,
    percent: Option<u8>,
    report: F,
}

impl<F: FnMut(u8)> Progress<F> {
    pub fn new(total: u64, report: F) -> Self {
        Self {
            total,
            done: 0,
            percent: None,
            report,
        }
    }

    pub fn add(&mut self, bytes: usize) {
        self.done += bytes as u64;
        let percent = (self.done * 100 / self.total.max(1)).min(100) as u8;
        if self.percent != Some(percent) {
            self.percent = Some(percent);
            (self.report)(percent);
        }
    }
}

/// The uploads and downloads that haven't finished, by transfer id.
pub(crate) type ActiveTransfers = Mutex<HashMap<String, ActiveTransfer>>;

pub(crate) struct ActiveTransfer {
    cancel: Arc<Notify>,
    /// The file that is uploaded, or `None` for a download.
    pub source: Option<PathBuf>,
}

/// One upload or download the user can watch and cancel.
pub(super) struct Transfer {
    event: TransferEvent,
    channel: Channel<TransferEvent>,
    pub cancel: Arc<Notify>,
}

impl Transfer {
    /// Announces a transfer that waits for its turn.
    pub fn queue(
        service: &TelegramService,
        name: &str,
        size: u64,
        source: Option<&Path>,
        channel: &Channel<TransferEvent>,
    ) -> Self {
        let transfer = Self {
            event: TransferEvent {
                id: Uuid::new_v4().to_string(),
                name: name.to_string(),
                size,
                state: TransferState::Queued,
            },
            channel: channel.clone(),
            cancel: Arc::new(Notify::new()),
        };
        service
            .transfers
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(
                transfer.event.id.clone(),
                ActiveTransfer {
                    cancel: transfer.cancel.clone(),
                    source: source.map(Path::to_path_buf),
                },
            );
        transfer.send(TransferState::Queued);
        transfer
    }

    fn send(&self, state: TransferState) {
        // Nobody is listening when the page was reloaded; the transfer itself goes on.
        let _ = self.channel.send(TransferEvent {
            state,
            ..self.event.clone()
        });
    }

    pub fn report(&self, percent: u8) {
        self.send(TransferState::Running { percent });
    }

    pub fn finish(self, service: &TelegramService, state: TransferState) {
        service
            .transfers
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(&self.event.id);
        self.send(state);
    }
}

/// Stops an upload or download, also one still waiting for its turn.
#[tauri::command]
pub(crate) async fn cancel_transfer(
    id: String,
    state: State<'_, TelegramState>,
) -> Result<(), String> {
    let service = state.service().await?;
    let transfers = service
        .transfers
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    if let Some(transfer) = transfers.get(&id) {
        transfer.cancel.notify_one();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn progress_reports_each_percent_once_from_zero() {
        let mut percents = Vec::new();
        let mut progress = Progress::new(1000, |percent| percents.push(percent));
        progress.add(0);
        for _ in 0..1000 {
            progress.add(1);
        }
        assert_eq!(progress.done, 1000);
        assert_eq!(percents, (0..=100).collect::<Vec<u8>>());
    }

    #[test]
    fn transfer_events_have_the_shape_the_frontend_reads() {
        let event = |state| {
            serde_json::to_value(TransferEvent {
                id: "1".to_string(),
                name: "a.txt".to_string(),
                size: 5,
                state,
            })
            .unwrap()
        };
        assert_eq!(
            event(TransferState::Running { percent: 40 }),
            serde_json::json!({
                "id": "1", "name": "a.txt", "size": 5, "status": "running", "percent": 40
            })
        );
        assert_eq!(
            event(TransferState::Done { item: None }),
            serde_json::json!({ "id": "1", "name": "a.txt", "size": 5, "status": "done" })
        );
        assert_eq!(
            event(TransferState::Failed {
                error: "no".to_string()
            }),
            serde_json::json!({
                "id": "1", "name": "a.txt", "size": 5, "status": "failed", "error": "no"
            })
        );
    }
}
