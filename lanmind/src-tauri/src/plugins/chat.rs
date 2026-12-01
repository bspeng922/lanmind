use super::package::{fail, Result};
use crate::{ai_provider, ai_types::TokenUsage, models::LlmConfig};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio_util::sync::CancellationToken;

const MAX_MESSAGES: usize = 128;
const MAX_CONTENT_BYTES: usize = 128 * 1024;
const MAX_OUTPUT_TOKENS: u32 = 16_384;
const DEFAULT_OUTPUT_TOKENS: u32 = 4096;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Request {
    messages: Vec<Message>,
    max_output_tokens: Option<u32>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Message {
    role: Role,
    content: String,
}

#[derive(Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Role {
    System,
    User,
    Assistant,
}

impl Request {
    pub(super) fn parse(payload: Value) -> Result<Self> {
        let request: Self = serde_json::from_value(payload).map_err(|_| fail("ARGUMENTS"))?;
        if request.messages.len() > MAX_MESSAGES
            || request.messages.last().is_none_or(|m| m.role != Role::User)
            || request.messages.iter().any(|m| m.content.trim().is_empty())
            || request
                .messages
                .iter()
                .map(|m| m.content.len())
                .sum::<usize>()
                > MAX_CONTENT_BYTES
            || request
                .max_output_tokens
                .is_some_and(|n| !(1..=MAX_OUTPUT_TOKENS).contains(&n))
        {
            return Err(fail("ARGUMENTS"));
        }
        Ok(request)
    }

    pub(super) async fn complete(
        self,
        config: &LlmConfig,
        cancel: &CancellationToken,
    ) -> Result<Value> {
        let messages = self
            .messages
            .into_iter()
            .map(|message| json!(message))
            .collect::<Vec<_>>();
        let mut parameters = config.generation_parameters.clone().unwrap_or_default();
        let host_limit = parameters.max_output_tokens.unwrap_or(MAX_OUTPUT_TOKENS);
        let requested = self
            .max_output_tokens
            .or(parameters.max_output_tokens)
            .unwrap_or(DEFAULT_OUTPUT_TOKENS);
        parameters.max_output_tokens = Some(requested.min(host_limit).min(MAX_OUTPUT_TOKENS));
        let completion =
            ai_provider::complete(config, &parameters, &messages, &[], cancel, |_| Ok(()))
                .await
                .map_err(|error| match error.code.as_str() {
                    "CANCELLED" => fail("CANCELLED"),
                    _ => fail("AI_PROVIDER"),
                })?;
        if !completion.calls.is_empty() || completion.finish == "tool_calls" {
            return Err(fail("AI_PROVIDER"));
        }
        let mut response = json!({ "text": completion.text, "finishReason": completion.finish });
        if let Some(usage) = completion.usage.as_ref().and_then(TokenUsage::from_value) {
            response["usage"] = json!(usage);
        }
        Ok(response)
    }
}
