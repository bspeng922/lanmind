//! Image generation through the configured provider and workspace-private storage.
use crate::{
    ai_models::http_client,
    ai_types::{id, AiError, AiResult, GeneratedImage},
    db::Database,
    models::LlmConfig,
    workspace_scope::WorkspaceContext,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{ImageFormat, ImageReader};
use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use std::{io::Cursor, time::Duration};
use tokio_util::sync::CancellationToken;

pub const TOOL_NAME: &str = "generate_image";
const MAX_IMAGE_BYTES: usize = 12 * 1024 * 1024;
const MAX_RESPONSE_BYTES: usize = MAX_IMAGE_BYTES.div_ceil(3) * 4 + 256 * 1024;

pub async fn generate(
    config: &LlmConfig,
    prompt: &str,
    description: &str,
    aspect_ratio: Option<&str>,
    cancel: &CancellationToken,
) -> AiResult<(GeneratedImage, Vec<u8>)> {
    let prompt = prompt.trim();
    let description = description.trim();
    if prompt.is_empty() || description.is_empty() {
        return Err(AiError::new(
            "INVALID_TOOL_ARGUMENTS",
            "生图提示词和图片描述不能为空",
        ));
    }
    let size = match aspect_ratio {
        Some("landscape") => "1536x1024",
        Some("portrait") => "1024x1536",
        _ => "1024x1024",
    };
    let request = http_client()?
        .post(format!(
            "{}/images/generations",
            config.base_url.trim_end_matches('/')
        ))
        .timeout(Duration::from_secs(240))
        .json(&json!({"model":config.model_name,"prompt":prompt,"size":size,"n":1}));
    let request = if config.api_key.is_empty() {
        request
    } else {
        request.bearer_auth(&config.api_key)
    };
    let mut response = tokio::select! {
        biased;
        _ = cancel.cancelled() => return Err(AiError::new("CANCELLED", "已停止")),
        result = request.send() => result.map_err(image_request_error)?,
    };
    let status = response.status();
    if !status.is_success() {
        return Err(AiError::new(
            match status.as_u16() {
                401 | 403 => "AUTHENTICATION_FAILED",
                429 => "IMAGE_RATE_LIMIT",
                _ => "IMAGE_PROVIDER_ERROR",
            },
            format!("生图接口返回 HTTP {}", status.as_u16()),
        ));
    }
    if response
        .content_length()
        .is_some_and(|size| size > MAX_RESPONSE_BYTES as u64)
    {
        return Err(image_too_large());
    }
    let mut body = Vec::new();
    loop {
        let chunk = tokio::select! {
            biased;
            _ = cancel.cancelled() => return Err(AiError::new("CANCELLED", "已停止")),
            result = response.chunk() => result.map_err(image_request_error)?,
        };
        let Some(chunk) = chunk else { break };
        if chunk.len() > MAX_RESPONSE_BYTES - body.len() {
            return Err(image_too_large());
        }
        body.extend_from_slice(&chunk);
    }
    let response: Value = serde_json::from_slice(&body).map_err(|_| invalid_image())?;
    let encoded = response["data"][0]["b64_json"]
        .as_str()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            AiError::new(
                "IMAGE_RESPONSE_FORMAT",
                "生图接口需要返回 data[0].b64_json 图片数据",
            )
        })?;
    if encoded.len() > MAX_IMAGE_BYTES.div_ceil(3) * 4 {
        return Err(image_too_large());
    }
    let bytes = STANDARD.decode(encoded).map_err(|_| invalid_image())?;
    let image = describe_image(&bytes, description)?;
    Ok((image, bytes))
}

fn image_request_error(error: reqwest::Error) -> AiError {
    if error.is_timeout() {
        AiError::new("IMAGE_PROVIDER_TIMEOUT", "生图服务响应超时")
    } else {
        AiError::new(
            "IMAGE_NETWORK_ERROR",
            "无法连接生图服务，请检查地址及服务状态",
        )
    }
}

fn image_too_large() -> AiError {
    AiError::new("IMAGE_TOO_LARGE", "生成的图片超出大小限制")
}

fn invalid_image() -> AiError {
    AiError::new(
        "INVALID_IMAGE_RESPONSE",
        "生图服务未返回有效的 PNG、JPEG 或 WebP 图片",
    )
}

fn describe_image(bytes: &[u8], description: &str) -> AiResult<GeneratedImage> {
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err(image_too_large());
    }
    let reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| invalid_image())?;
    let mime_type = match reader.format() {
        Some(ImageFormat::Png) => "image/png",
        Some(ImageFormat::Jpeg) => "image/jpeg",
        Some(ImageFormat::WebP) => "image/webp",
        _ => return Err(invalid_image()),
    };
    let (width, height) = reader.into_dimensions().map_err(|_| invalid_image())?;
    if width == 0 || height == 0 || width > 4096 || height > 4096 {
        return Err(image_too_large());
    }
    Ok(GeneratedImage {
        id: id("image"),
        mime_type: mime_type.into(),
        width,
        height,
        description: description.into(),
    })
}

impl Database {
    pub(crate) fn ai_store_generated_image(
        &self,
        scope: &WorkspaceContext,
        run_id: &str,
        image: &GeneratedImage,
        bytes: &[u8],
    ) -> AiResult<()> {
        self.conn.execute(
            "INSERT INTO ai_generated_images(workspace_id,user_id,id,run_id,bytes) VALUES(?,?,?,?,?)",
            params![scope.workspace_id, scope.user_id, image.id, run_id, bytes],
        )?;
        Ok(())
    }

    pub(crate) fn ai_read_generated_image(
        &self,
        scope: &WorkspaceContext,
        id: &str,
    ) -> AiResult<Value> {
        let bytes: Option<Vec<u8>> = self
            .conn
            .query_row(
                "SELECT bytes FROM ai_generated_images WHERE workspace_id=? AND user_id=? AND id=?",
                params![scope.workspace_id, scope.user_id, id],
                |row| row.get(0),
            )
            .optional()?;
        let bytes = bytes.ok_or_else(|| AiError::new("IMAGE_NOT_FOUND", "图片不存在或无权访问"))?;
        Ok(json!(STANDARD.encode(bytes)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{http::HeaderMap, routing::post, Json, Router};
    use tokio::net::TcpListener;

    const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0OkAAAAASUVORK5CYII=";

    #[test]
    fn ai_image_decoders_recognize_supported_formats() {
        for (format, mime_type) in [
            (ImageFormat::Png, "image/png"),
            (ImageFormat::Jpeg, "image/jpeg"),
            (ImageFormat::WebP, "image/webp"),
        ] {
            let mut bytes = Cursor::new(Vec::new());
            image::DynamicImage::new_rgb8(2, 3)
                .write_to(&mut bytes, format)
                .unwrap();
            let image = describe_image(bytes.get_ref(), "Fixture").unwrap();
            assert_eq!((image.width, image.height), (2, 3));
            assert_eq!(image.mime_type, mime_type);
        }
    }

    #[tokio::test]
    async fn ai_image_provider_posts_the_prompt_and_accepts_only_raster_bytes() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let router = Router::new().route(
            "/proxy/v1/images/generations",
            post(|headers: HeaderMap, Json(body): Json<Value>| async move {
                assert_eq!(headers["authorization"], "Bearer fixture-only");
                assert_eq!(body, json!({"model":"fixture-image","prompt":"A mountain","size":"1536x1024","n":1}));
                Json(json!({"data":[{"b64_json":PNG}]}))
            }),
        ).route("/url-only/images/generations", post(|| async {
            Json(json!({"data":[{"url":"http://127.0.0.1/image.png"}]}))
        })).route("/hang/images/generations", post(|| async {
            std::future::pending::<Json<Value>>().await
        }));
        let server = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        let mut config = LlmConfig {
            protocol: "openai".into(),
            base_url: format!("http://{address}/proxy/v1"),
            api_key: "fixture-only".into(),
            model_name: "fixture-image".into(),
            generation_parameters: None,
        };
        let cancel = CancellationToken::new();
        let (image, bytes) = generate(
            &config,
            " A mountain ",
            "Mountain",
            Some("landscape"),
            &cancel,
        )
        .await
        .unwrap();
        assert_eq!((image.width, image.height), (1, 1));
        assert_eq!(image.mime_type, "image/png");
        assert_eq!(STANDARD.encode(bytes), PNG);
        assert!(describe_image(b"<svg/>", "test").is_err());

        config.base_url = format!("http://{address}/url-only");
        let error = generate(&config, "A mountain", "Mountain", None, &cancel)
            .await
            .unwrap_err();
        assert_eq!(error.code, "IMAGE_RESPONSE_FORMAT");

        config.base_url = format!("http://{address}/hang");
        let timeout = async {
            tokio::time::sleep(Duration::from_millis(50)).await;
            cancel.cancel();
        };
        let (result, ()) = tokio::join!(
            generate(&config, "A mountain", "Mountain", None, &cancel),
            timeout
        );
        assert_eq!(result.unwrap_err().code, "CANCELLED");
        server.abort();
    }
}
