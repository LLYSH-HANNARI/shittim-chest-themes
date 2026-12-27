use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{BufWriter, Read, Seek, SeekFrom, Write};
use std::path::Path;

/// Electron ASAR v3+ 标准 4MB 分块校验大小
const ASAR_BLOCK_SIZE: usize = 4 * 1024 * 1024;
/// ASAR JSON 头安全上限（64 MiB），防止畸形 Pickle 头在 Seek 模式下触发 OOM
pub const MAX_ASAR_HEADER_BYTES: usize = 64 * 1024 * 1024;
/// 流式读写与哈希计算的固定缓冲大小（64 KiB）
const STREAM_IO_BUF_SIZE: usize = 64 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileIntegrity {
    pub algorithm: String,
    pub hash: String,
    #[serde(rename = "blockSize")]
    pub block_size: usize,
    pub blocks: Vec<String>,
}

/// ASAR 归档头节点（兼容目录、普通文件、unpacked、executable、symlink）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AsarNode {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub files: Option<BTreeMap<String, AsarNode>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub offset: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unpacked: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub executable: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub link: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub integrity: Option<FileIntegrity>,
    #[serde(flatten, default, skip_serializing_if = "BTreeMap::is_empty")]
    pub extra: BTreeMap<String, serde_json::Value>,
}

pub struct AsarArchive<'a> {
    pub raw: &'a [u8],
    pub header: AsarNode,
    pub data_base_offset: usize,
}

/// 校验通过的 ASAR Pickle 头布局信息
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AsarHeaderLayout {
    pub str_len: usize,
    pub json_end: u64,
    pub data_base_offset: u64,
}

/// 严格按 CE-RS-4 校验 Chromium Pickle 16 字节头与安全上限，供内存版与流式 Seek 版共用
pub fn parse_pickle_header_prefix(prefix: &[u8; 16], total_len: u64) -> Result<AsarHeaderLayout> {
    if total_len < 16 {
        bail!("ASAR 文件过小（{total_len} bytes），不是合法归档");
    }
    let pickle_size = u32::from_le_bytes([prefix[0], prefix[1], prefix[2], prefix[3]]);
    if pickle_size != 4 {
        bail!("ASAR Pickle 头大小非法：expected 4, got {pickle_size}");
    }
    let header_payload_size =
        u32::from_le_bytes([prefix[4], prefix[5], prefix[6], prefix[7]]) as u64;
    let aligned_str_area_size =
        u32::from_le_bytes([prefix[8], prefix[9], prefix[10], prefix[11]]) as u64;
    let str_len_u64 =
        u32::from_le_bytes([prefix[12], prefix[13], prefix[14], prefix[15]]) as u64;

    if str_len_u64 > MAX_ASAR_HEADER_BYTES as u64 {
        bail!("ASAR header JSON 超出安全上限：{str_len_u64} > {MAX_ASAR_HEADER_BYTES}");
    }
    let min_aligned = 4u64
        .checked_add(str_len_u64)
        .context("ASAR aligned_str_area_size 溢出")?;
    if aligned_str_area_size < min_aligned {
        bail!("ASAR aligned_str_area_size 非法：{aligned_str_area_size} < {min_aligned}");
    }
    let min_payload = 4u64
        .checked_add(aligned_str_area_size)
        .context("ASAR header_payload_size 溢出")?;
    if header_payload_size < min_payload {
        bail!("ASAR header_payload_size 非法：{header_payload_size} < {min_payload}");
    }

    let json_end = 16u64
        .checked_add(str_len_u64)
        .context("ASAR header length overflow")?;
    let data_base_offset = 8u64
        .checked_add(header_payload_size)
        .context("ASAR data_base_offset overflow")?;
    if data_base_offset < json_end {
        bail!("ASAR data_base_offset 小于 JSON 结束位置：{data_base_offset} < {json_end}");
    }
    if data_base_offset > total_len {
        bail!("ASAR data_base_offset 越界：offset={data_base_offset}, total={total_len}");
    }

    let str_len = usize::try_from(str_len_u64).context("ASAR header 长度超出平台地址空间")?;
    Ok(AsarHeaderLayout {
        str_len,
        json_end,
        data_base_offset,
    })
}

/// 仅当既有完整性元数据为完整有效的 SHA256 分块结构时才允许复用
fn is_reusable_integrity(fi: &FileIntegrity) -> bool {
    fi.algorithm == "SHA256" && !fi.hash.is_empty() && fi.block_size > 0 && !fi.blocks.is_empty()
}

/// 单趟计算字节流的整文件 SHA256 与 4MB 分块校验信息（含 0 字节单块兼容）
pub fn compute_integrity(data: &[u8]) -> FileIntegrity {
    if data.len() <= ASAR_BLOCK_SIZE {
        let full_hash = hex::encode(Sha256::digest(data));
        return FileIntegrity {
            algorithm: "SHA256".to_string(),
            hash: full_hash.clone(),
            block_size: ASAR_BLOCK_SIZE,
            blocks: vec![full_hash],
        };
    }

    let mut full_hasher = Sha256::new();
    let mut blocks = Vec::with_capacity(data.len().div_ceil(ASAR_BLOCK_SIZE));
    for chunk in data.chunks(ASAR_BLOCK_SIZE) {
        full_hasher.update(chunk);
        blocks.push(hex::encode(Sha256::digest(chunk)));
    }
    FileIntegrity {
        algorithm: "SHA256".to_string(),
        hash: hex::encode(full_hasher.finalize()),
        block_size: ASAR_BLOCK_SIZE,
        blocks,
    }
}

/// 固定 64 KiB 缓冲单趟流式计算指定长度的整文件与 4MB 分块 SHA256
fn compute_integrity_from_reader<R: Read>(reader: &mut R, size: u64) -> Result<FileIntegrity> {
    if size == 0 {
        return Ok(compute_integrity(&[]));
    }

    let mut full_hasher = Sha256::new();
    let mut block_hasher = Sha256::new();
    let mut blocks = Vec::with_capacity((size as usize).div_ceil(ASAR_BLOCK_SIZE));
    let mut remaining = size;
    let mut in_block = 0usize;
    let mut buf = vec![0u8; STREAM_IO_BUF_SIZE];

    while remaining > 0 {
        let max_this_read = remaining
            .min(STREAM_IO_BUF_SIZE as u64)
            .min((ASAR_BLOCK_SIZE - in_block) as u64) as usize;
        reader
            .read_exact(&mut buf[..max_this_read])
            .context("流式计算 ASAR 节点完整性时读取数据失败")?;
        let slice = &buf[..max_this_read];
        full_hasher.update(slice);
        block_hasher.update(slice);
        remaining -= max_this_read as u64;
        in_block += max_this_read;

        if in_block == ASAR_BLOCK_SIZE || remaining == 0 {
            let block_digest = std::mem::take(&mut block_hasher).finalize();
            blocks.push(hex::encode(block_digest));
            in_block = 0;
        }
    }

    Ok(FileIntegrity {
        algorithm: "SHA256".to_string(),
        hash: hex::encode(full_hasher.finalize()),
        block_size: ASAR_BLOCK_SIZE,
        blocks,
    })
}

/// 按相对路径定位归档内打包文件的绝对偏移与大小（全 u64 溢出检查）
fn locate_packed_file_span(
    header: &AsarNode,
    data_base_offset: u64,
    total_len: u64,
    rel_path: &str,
) -> Result<Option<(u64, u64)>> {
    let mut cur = header;
    for part in rel_path.split('/').filter(|p| !p.is_empty()) {
        let Some(children) = &cur.files else {
            return Ok(None);
        };
        let Some(next) = children.get(part) else {
            return Ok(None);
        };
        cur = next;
    }
    if cur.unpacked == Some(true) || cur.link.is_some() {
        return Ok(None);
    }
    let (Some(offset_str), Some(size)) = (&cur.offset, cur.size) else {
        return Ok(None);
    };
    let rel_offset: u64 = offset_str
        .parse()
        .with_context(|| format!("无效的 ASAR 节点 offset: {offset_str}"))?;
    let abs_start = data_base_offset
        .checked_add(rel_offset)
        .context("ASAR 文件起始偏移溢出")?;
    let abs_end = abs_start
        .checked_add(size)
        .context("ASAR 文件结束偏移溢出")?;
    if abs_end > total_len {
        bail!("ASAR 文件节点 {rel_path} 数据越界 ({abs_start}..{abs_end} > {total_len})");
    }
    Ok(Some((abs_start, size)))
}

/// 递归校验整棵 ASAR 树的所有打包叶子节点偏移均不溢出且不越界
fn validate_node_bounds(header: &AsarNode, data_base_offset: u64, total_len: u64) -> Result<()> {
    fn walk(node: &AsarNode, rel_path: &str, data_base: u64, total_len: u64) -> Result<()> {
        if let Some(children) = &node.files {
            for (name, child) in children {
                let child_path = if rel_path.is_empty() {
                    name.clone()
                } else {
                    format!("{rel_path}/{name}")
                };
                walk(child, &child_path, data_base, total_len)?;
            }
            return Ok(());
        }
        if node.unpacked == Some(true) || node.link.is_some() {
            return Ok(());
        }
        let rel_offset: u64 = node
            .offset
            .as_deref()
            .with_context(|| format!("ASAR 节点 {rel_path} 缺少 offset"))?
            .parse()
            .with_context(|| format!("ASAR 节点 {rel_path} offset 格式非法"))?;
        let size = node
            .size
            .with_context(|| format!("ASAR 节点 {rel_path} 缺少 size"))?;
        let abs_start = data_base
            .checked_add(rel_offset)
            .context("ASAR 节点起始偏移溢出")?;
        let abs_end = abs_start
            .checked_add(size)
            .context("ASAR 节点结束偏移溢出")?;
        if abs_end > total_len {
            bail!("ASAR 节点 {rel_path} 数据越界 ({abs_start}..{abs_end} > {total_len})");
        }
        Ok(())
    }
    walk(header, "", data_base_offset, total_len)
}

enum RepackSpan<'a> {
    SourceRange { abs_offset: u64, len: u64 },
    Replaced(&'a [u8]),
}

struct RepackPlan<'a> {
    header_bytes: Vec<u8>,
    total_data_len: u64,
    spans: Vec<RepackSpan<'a>>,
}

/// 单一真相源重打包规划器：保留 CE-RS-3 目录元数据、编码 4 字节对齐头、合并相邻未改 SourceRange
fn plan_repack<'a, F>(
    header: &AsarNode,
    old_data_base: u64,
    old_total_len: u64,
    replacements: &'a BTreeMap<String, Vec<u8>>,
    mut compute_source_integrity: F,
) -> Result<RepackPlan<'a>>
where
    F: FnMut(u64, u64) -> Result<FileIntegrity>,
{
    validate_node_bounds(header, old_data_base, old_total_len)?;
    let mut spans: Vec<RepackSpan<'a>> = Vec::new();
    let mut current_offset: u64 = 0;

    fn clone_node<'a, F>(
        node: &AsarNode,
        rel_path: &str,
        old_data_base: u64,
        old_total_len: u64,
        replacements: &'a BTreeMap<String, Vec<u8>>,
        compute_source_integrity: &mut F,
        spans: &mut Vec<RepackSpan<'a>>,
        current_offset: &mut u64,
    ) -> Result<AsarNode>
    where
        F: FnMut(u64, u64) -> Result<FileIntegrity>,
    {
        if let Some(children) = &node.files {
            let mut new_files = BTreeMap::new();
            for (name, child) in children {
                let child_path = if rel_path.is_empty() {
                    name.clone()
                } else {
                    format!("{rel_path}/{name}")
                };
                let new_child = clone_node(
                    child,
                    &child_path,
                    old_data_base,
                    old_total_len,
                    replacements,
                    compute_source_integrity,
                    spans,
                    current_offset,
                )?;
                new_files.insert(name.clone(), new_child);
            }
            return Ok(AsarNode {
                files: Some(new_files),
                size: None,
                offset: None,
                unpacked: node.unpacked,
                executable: None,
                link: None,
                integrity: None,
                extra: node.extra.clone(),
            });
        }

        if node.unpacked == Some(true) || node.link.is_some() {
            return Ok(node.clone());
        }

        if let Some(replaced) = replacements.get(rel_path) {
            let len = replaced.len() as u64;
            let integrity = compute_integrity(replaced);
            let node_offset = *current_offset;
            *current_offset = current_offset
                .checked_add(len)
                .context("ASAR 重打包偏移溢出")?;
            if !replaced.is_empty() {
                spans.push(RepackSpan::Replaced(replaced.as_slice()));
            }
            return Ok(AsarNode {
                files: None,
                size: Some(len),
                offset: Some(node_offset.to_string()),
                unpacked: node.unpacked,
                executable: node.executable,
                link: node.link.clone(),
                integrity: Some(integrity),
                extra: node.extra.clone(),
            });
        }

        let old_off: u64 = node
            .offset
            .as_deref()
            .with_context(|| format!("节点 {rel_path} 缺少 offset"))?
            .parse()
            .with_context(|| format!("节点 {rel_path} offset 格式非法"))?;
        let old_size = node
            .size
            .with_context(|| format!("节点 {rel_path} 缺少 size"))?;
        let abs_start = old_data_base
            .checked_add(old_off)
            .context("ASAR 节点偏移溢出")?;
        let abs_end = abs_start
            .checked_add(old_size)
            .context("ASAR 节点长度溢出")?;
        if abs_end > old_total_len {
            bail!("ASAR 节点 {rel_path} 越界");
        }

        let integrity = match node.integrity.as_ref() {
            Some(fi) if is_reusable_integrity(fi) => fi.clone(),
            _ => compute_source_integrity(abs_start, old_size)?,
        };

        let node_offset = *current_offset;
        *current_offset = current_offset
            .checked_add(old_size)
            .context("ASAR 重打包偏移溢出")?;

        if old_size > 0 {
            let merged = if let Some(RepackSpan::SourceRange { abs_offset, len }) = spans.last_mut()
            {
                if abs_offset.checked_add(*len) == Some(abs_start) {
                    *len = len.checked_add(old_size).context("ASAR 合并数据段长度溢出")?;
                    true
                } else {
                    false
                }
            } else {
                false
            };
            if !merged {
                spans.push(RepackSpan::SourceRange {
                    abs_offset: abs_start,
                    len: old_size,
                });
            }
        }

        Ok(AsarNode {
            files: None,
            size: Some(old_size),
            offset: Some(node_offset.to_string()),
            unpacked: node.unpacked,
            executable: node.executable,
            link: node.link.clone(),
            integrity: Some(integrity),
            extra: node.extra.clone(),
        })
    }

    let new_root = clone_node(
        header,
        "",
        old_data_base,
        old_total_len,
        replacements,
        &mut compute_source_integrity,
        &mut spans,
        &mut current_offset,
    )?;

    let header_json = serde_json::to_vec(&new_root)?;
    let str_len = header_json.len();
    if str_len > MAX_ASAR_HEADER_BYTES {
        bail!("重打包 ASAR header JSON 超出安全上限：{str_len} > {MAX_ASAR_HEADER_BYTES}");
    }
    let padding_bytes = (4 - (str_len % 4)) % 4;
    let aligned_str_area_size = 4usize
        .checked_add(str_len)
        .and_then(|v| v.checked_add(padding_bytes))
        .context("ASAR aligned_str_area_size 溢出")?;
    let header_payload_size = 4usize
        .checked_add(aligned_str_area_size)
        .context("ASAR header_payload_size 溢出")?;

    let aligned_u32 =
        u32::try_from(aligned_str_area_size).context("ASAR aligned_str_area_size 超出 u32")?;
    let payload_u32 =
        u32::try_from(header_payload_size).context("ASAR header_payload_size 超出 u32")?;
    let str_len_u32 = u32::try_from(str_len).context("ASAR header str_len 超出 u32")?;

    let mut header_bytes = Vec::with_capacity(16 + str_len + padding_bytes);
    header_bytes.extend_from_slice(&4u32.to_le_bytes());
    header_bytes.extend_from_slice(&payload_u32.to_le_bytes());
    header_bytes.extend_from_slice(&aligned_u32.to_le_bytes());
    header_bytes.extend_from_slice(&str_len_u32.to_le_bytes());
    header_bytes.extend_from_slice(&header_json);
    header_bytes.resize(header_bytes.len() + padding_bytes, 0u8);

    Ok(RepackPlan {
        header_bytes,
        total_data_len: current_offset,
        spans,
    })
}

/// 带同步 SHA256 摘要计算的 64 KiB 缓冲写入器，流式重打包单趟输出整包指纹
struct HashingBufWriter {
    inner: BufWriter<File>,
    hasher: Sha256,
}

impl HashingBufWriter {
    fn new(file: File) -> Self {
        Self {
            inner: BufWriter::with_capacity(STREAM_IO_BUF_SIZE, file),
            hasher: Sha256::new(),
        }
    }

    fn write_all(&mut self, data: &[u8]) -> Result<()> {
        self.hasher.update(data);
        self.inner.write_all(data).context("流式写入 ASAR 数据失败")
    }

    fn finish(mut self) -> Result<String> {
        self.inner.flush().context("刷新 ASAR 输出缓冲失败")?;
        drop(self.inner);
        Ok(hex::encode(self.hasher.finalize()))
    }
}

/// 基于单个 File 句柄的按需 Seek ASAR 读取与流式重打包器（零整包常驻内存）
pub struct AsarFileReader {
    file: File,
    pub header: AsarNode,
    pub data_base_offset: u64,
    pub file_len: u64,
}

impl AsarFileReader {
    pub fn open(path: &Path) -> Result<Self> {
        let file = File::open(path).with_context(|| format!("打开 {} 失败", path.display()))?;
        Self::from_file(file)
    }

    /// 绑定单一已打开 File 句柄，取同一句柄的 metadata 长度并严格校验 CE-RS-4 头
    pub fn from_file(mut file: File) -> Result<Self> {
        let file_len = file
            .metadata()
            .context("读取 ASAR 文件句柄元数据失败")?
            .len();
        if file_len < 16 {
            bail!("ASAR 文件过小（{file_len} bytes），不是合法归档");
        }
        file.seek(SeekFrom::Start(0))
            .context("定位 ASAR 文件头失败")?;
        let mut prefix = [0u8; 16];
        file.read_exact(&mut prefix)
            .context("读取 ASAR 16 字节头失败")?;
        let layout = parse_pickle_header_prefix(&prefix, file_len)?;

        let mut json_buf = vec![0u8; layout.str_len];
        file.read_exact(&mut json_buf)
            .context("读取 ASAR header JSON 失败")?;
        let header_str =
            std::str::from_utf8(&json_buf).context("ASAR header JSON 不是合法 UTF-8")?;
        let header: AsarNode =
            serde_json::from_str(header_str).context("解析 ASAR header JSON 失败")?;

        Ok(Self {
            file,
            header,
            data_base_offset: layout.data_base_offset,
            file_len,
        })
    }

    /// 仅 Seek 读取指定相对路径的单个节点内容，严格执行 u64 溢出与越界校验
    pub fn read_file(&mut self, rel_path: &str) -> Result<Option<Vec<u8>>> {
        let Some((abs_start, size)) =
            locate_packed_file_span(&self.header, self.data_base_offset, self.file_len, rel_path)?
        else {
            return Ok(None);
        };
        let size_usize = usize::try_from(size).context("ASAR 文件大小超出平台地址空间")?;
        let mut buf = vec![0u8; size_usize];
        self.file
            .seek(SeekFrom::Start(abs_start))
            .with_context(|| format!("定位 ASAR 节点 {rel_path} 失败"))?;
        self.file
            .read_exact(&mut buf)
            .with_context(|| format!("读取 ASAR 节点 {rel_path} 失败"))?;
        Ok(Some(buf))
    }

    /// 校验归档内所有打包文件节点的 offset + size 是否均在当前句柄长度之内
    pub fn validate_all_bounds(&self) -> Result<()> {
        validate_node_bounds(&self.header, self.data_base_offset, self.file_len)
    }

    /// 在同一打开的文件句柄上从头 64 KiB 流式计算 SHA256，并返回实际哈希字节数（防 TOCTOU）
    pub fn sha256_all(&mut self) -> Result<(String, u64)> {
        self.file
            .seek(SeekFrom::Start(0))
            .context("重置 ASAR 句柄至起点以计算 SHA256 失败")?;
        let mut hasher = Sha256::new();
        let mut buf = vec![0u8; STREAM_IO_BUF_SIZE];
        let mut total_read = 0u64;
        loop {
            let n = self
                .file
                .read(&mut buf)
                .context("流式读取 ASAR 计算 SHA256 失败")?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
            total_read = total_read
                .checked_add(n as u64)
                .context("ASAR 流式哈希字节计数溢出")?;
        }
        Ok((hex::encode(hasher.finalize()), total_read))
    }

    /// 与内存版共用 plan_repack 流式输出到目标路径，同步算整包 SHA256，并在关闭写句柄后回读全校验
    pub fn repack_to_path(
        &mut self,
        replacements: &BTreeMap<String, Vec<u8>>,
        out_path: &Path,
    ) -> Result<String> {
        let plan = plan_repack(
            &self.header,
            self.data_base_offset,
            self.file_len,
            replacements,
            |abs_start, len| {
                self.file
                    .seek(SeekFrom::Start(abs_start))
                    .context("定位未改节点重算完整性失败")?;
                compute_integrity_from_reader(&mut self.file, len)
            },
        )?;

        let write_result = (|| -> Result<String> {
            let out_file = File::create(out_path)
                .with_context(|| format!("创建重打包输出文件 {} 失败", out_path.display()))?;
            let mut writer = HashingBufWriter::new(out_file);
            writer.write_all(&plan.header_bytes)?;

            let mut io_buf = vec![0u8; STREAM_IO_BUF_SIZE];
            for span in &plan.spans {
                match span {
                    RepackSpan::Replaced(bytes) => writer.write_all(bytes)?,
                    RepackSpan::SourceRange { abs_offset, len } => {
                        self.file
                            .seek(SeekFrom::Start(*abs_offset))
                            .context("定位源 ASAR 数据段失败")?;
                        let mut remaining = *len;
                        while remaining > 0 {
                            let chunk_len = remaining.min(STREAM_IO_BUF_SIZE as u64) as usize;
                            self.file
                                .read_exact(&mut io_buf[..chunk_len])
                                .context("流式读取源 ASAR 数据段失败")?;
                            writer.write_all(&io_buf[..chunk_len])?;
                            remaining -= chunk_len as u64;
                        }
                    }
                }
            }

            // flush 并释放写句柄后再执行重开回读校验
            let sha256 = writer.finish()?;

            let mut verified = AsarFileReader::open(out_path)?;
            verified.validate_all_bounds()?;
            for (rel_path, expected) in replacements {
                let actual = verified
                    .read_file(rel_path)?
                    .with_context(|| format!("流式重打包校验失败：找不到 {rel_path}"))?;
                if actual.as_slice() != expected.as_slice() {
                    bail!(
                        "流式重打包校验失败：{rel_path} 内容不匹配 (actual={} bytes, expected={} bytes)",
                        actual.len(),
                        expected.len()
                    );
                }
            }
            drop(verified);
            Ok(sha256)
        })();

        if write_result.is_err() {
            let _ = fs::remove_file(out_path);
        }
        write_result
    }
}

impl<'a> AsarArchive<'a> {
    /// 解析 ASAR 归档文件（Chromium Pickle 16 字节头 + JSON 树，完整落实 CE-RS-4）
    pub fn parse(raw: &'a [u8]) -> Result<Self> {
        let prefix: &[u8; 16] = raw
            .get(0..16)
            .and_then(|s| s.try_into().ok())
            .with_context(|| format!("ASAR 文件过小（{} bytes），不是合法归档", raw.len()))?;
        let layout = parse_pickle_header_prefix(prefix, raw.len() as u64)?;
        let json_end = usize::try_from(layout.json_end).context("ASAR header 结束偏移溢出")?;
        let data_base_offset =
            usize::try_from(layout.data_base_offset).context("ASAR data_base_offset 超出地址空间")?;

        let header_str = std::str::from_utf8(&raw[16..json_end])
            .context("ASAR header JSON 不是合法 UTF-8")?;
        let header: AsarNode =
            serde_json::from_str(header_str).context("解析 ASAR header JSON 失败")?;

        Ok(Self {
            raw,
            header,
            data_base_offset,
        })
    }

    /// 按相对路径读取归档内的文件字节（例如 "dist/loadingOverlay.js"）
    pub fn read_file(&self, rel_path: &str) -> Result<Option<Vec<u8>>> {
        let Some((abs_start, size)) = locate_packed_file_span(
            &self.header,
            self.data_base_offset as u64,
            self.raw.len() as u64,
            rel_path,
        )?
        else {
            return Ok(None);
        };
        let start = usize::try_from(abs_start).context("ASAR 文件起始偏移超出平台地址空间")?;
        let size_usize = usize::try_from(size).context("ASAR 文件大小超出平台地址空间")?;
        let end = start.checked_add(size_usize).context("ASAR 文件结束偏移溢出")?;
        Ok(Some(self.raw[start..end].to_vec()))
    }

    /// 校验归档内所有打包文件节点的 offset + size 是否均在原始字节范围之内
    pub fn validate_all_bounds(&self) -> Result<()> {
        validate_node_bounds(&self.header, self.data_base_offset as u64, self.raw.len() as u64)
    }

    /// 就地替换指定路径文件并重新打包为标准 ASAR（与流式版共享 plan_repack 单一规划源）
    pub fn repack<'b>(&'b self, replacements: &'b BTreeMap<String, Vec<u8>>) -> Result<Vec<u8>> {
        let plan = plan_repack(
            &self.header,
            self.data_base_offset as u64,
            self.raw.len() as u64,
            replacements,
            |abs_start, len| {
                let start = usize::try_from(abs_start).context("ASAR 节点起始偏移超出地址空间")?;
                let size = usize::try_from(len).context("ASAR 节点长度超出地址空间")?;
                let end = start.checked_add(size).context("ASAR 节点结束偏移溢出")?;
                Ok(compute_integrity(&self.raw[start..end]))
            },
        )?;

        let data_len_usize =
            usize::try_from(plan.total_data_len).context("ASAR 重打包输出总长度超出地址空间")?;
        let total_cap = plan
            .header_bytes
            .len()
            .checked_add(data_len_usize)
            .context("ASAR 重打包输出容量溢出")?;
        let mut out = Vec::with_capacity(total_cap);
        out.extend_from_slice(&plan.header_bytes);

        for span in &plan.spans {
            match span {
                RepackSpan::Replaced(bytes) => out.extend_from_slice(bytes),
                RepackSpan::SourceRange { abs_offset, len } => {
                    let start = usize::try_from(*abs_offset)
                        .context("ASAR 源数据段起始偏移超出地址空间")?;
                    let size = usize::try_from(*len).context("ASAR 源数据段长度超出地址空间")?;
                    let end = start.checked_add(size).context("ASAR 源数据段结束偏移溢出")?;
                    out.extend_from_slice(&self.raw[start..end]);
                }
            }
        }

        // 回读校验全节点边界及所有被替换节点的逐字节一致性
        let verified = AsarArchive::parse(&out)?;
        verified.validate_all_bounds()?;
        for (rel_path, expected) in replacements {
            let actual = verified
                .read_file(rel_path)?
                .with_context(|| format!("重打包校验失败：找不到 {rel_path}"))?;
            if actual.as_slice() != expected.as_slice() {
                bail!(
                    "重打包校验失败：{rel_path} 内容不匹配 ({} != {})",
                    actual.len(),
                    expected.len()
                );
            }
        }

        Ok(out)
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    pub fn build_test_asar(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut root_files = BTreeMap::new();
        let mut dist_files = BTreeMap::new();
        let mut chunks = Vec::new();
        let mut offset = 0usize;

        for (rel, data) in files {
            let integrity = compute_integrity(data);
            let node = AsarNode {
                files: None,
                size: Some(data.len() as u64),
                offset: Some(offset.to_string()),
                unpacked: None,
                executable: None,
                link: None,
                integrity: Some(integrity),
                extra: BTreeMap::new(),
            };
            offset += data.len();
            chunks.push(*data);
            if let Some(rest) = rel.strip_prefix("dist/") {
                dist_files.insert(rest.to_string(), node);
            } else {
                root_files.insert((*rel).to_string(), node);
            }
        }

        if !dist_files.is_empty() {
            root_files.insert(
                "dist".to_string(),
                AsarNode {
                    files: Some(dist_files),
                    size: None,
                    offset: None,
                    unpacked: None,
                    executable: None,
                    link: None,
                    integrity: None,
                    extra: BTreeMap::new(),
                },
            );
        }

        root_files.insert(
            "native.node".to_string(),
            AsarNode {
                files: None,
                size: Some(128),
                offset: None,
                unpacked: Some(true),
                executable: None,
                link: None,
                integrity: None,
                extra: BTreeMap::new(),
            },
        );

        let root = AsarNode {
            files: Some(root_files),
            size: None,
            offset: None,
            unpacked: None,
            executable: None,
            link: None,
            integrity: None,
            extra: BTreeMap::new(),
        };
        let header_json = serde_json::to_vec(&root).unwrap();
        let str_len = header_json.len();
        let pad = (4 - (str_len % 4)) % 4;
        let aligned = 4 + str_len + pad;
        let payload_size = 4 + aligned;

        let mut out = Vec::new();
        out.extend_from_slice(&4u32.to_le_bytes());
        out.extend_from_slice(&(payload_size as u32).to_le_bytes());
        out.extend_from_slice(&(aligned as u32).to_le_bytes());
        out.extend_from_slice(&(str_len as u32).to_le_bytes());
        out.extend_from_slice(&header_json);
        out.resize(out.len() + pad, 0);
        for c in chunks {
            out.extend_from_slice(c);
        }
        out
    }

    #[test]
    fn roundtrip_and_unpacked_preserved() {
        let raw = build_test_asar(&[
            ("package.json", br#"{"version":"2.34.0"}"#),
            ("dist/loadingOverlay.js", b"console.log('orig');"),
        ]);
        let parsed = AsarArchive::parse(&raw).unwrap();
        let mut repl = BTreeMap::new();
        repl.insert(
            "dist/loadingOverlay.js".to_string(),
            b"console.log('patched-longer-content');".to_vec(),
        );
        let repacked = parsed.repack(&repl).unwrap();
        let verified = AsarArchive::parse(&repacked).unwrap();
        assert_eq!(
            verified.read_file("package.json").unwrap().unwrap(),
            br#"{"version":"2.34.0"}"#
        );
        assert_eq!(
            verified.read_file("dist/loadingOverlay.js").unwrap().unwrap(),
            b"console.log('patched-longer-content');"
        );
        assert_eq!(
            verified
                .header
                .files
                .as_ref()
                .unwrap()
                .get("native.node")
                .unwrap()
                .unpacked,
            Some(true)
        );
    }

    #[test]
    fn repack_preserves_extra_metadata_and_dir_unpacked() {
        let mut raw = build_test_asar(&[("package.json", br#"{"v":1}"#)]);
        let mut parsed = AsarArchive::parse(&raw).unwrap();
        let dir_node = AsarNode {
            files: Some(BTreeMap::new()),
            size: None,
            offset: None,
            unpacked: Some(true),
            executable: None,
            link: None,
            integrity: None,
            extra: BTreeMap::from([("customFlag".to_string(), serde_json::json!(42))]),
        };
        parsed
            .header
            .files
            .as_mut()
            .unwrap()
            .insert("unpacked_dir".to_string(), dir_node);
        let repacked = parsed.repack(&BTreeMap::new()).unwrap();
        let verified = AsarArchive::parse(&repacked).unwrap();
        let dir = verified
            .header
            .files
            .as_ref()
            .unwrap()
            .get("unpacked_dir")
            .unwrap();
        assert_eq!(dir.unpacked, Some(true));
        assert_eq!(dir.extra.get("customFlag"), Some(&serde_json::json!(42)));
        let _ = &mut raw;
    }

    #[test]
    fn validate_all_bounds_rejects_oob_and_overflow() {
        let raw = build_test_asar(&[("package.json", br#"{"v":1}"#)]);
        let mut parsed = AsarArchive::parse(&raw).unwrap();
        assert!(parsed.validate_all_bounds().is_ok());
        parsed
            .header
            .files
            .as_mut()
            .unwrap()
            .get_mut("package.json")
            .unwrap()
            .size = Some(999_999);
        assert!(parsed.validate_all_bounds().is_err());
        parsed
            .header
            .files
            .as_mut()
            .unwrap()
            .get_mut("package.json")
            .unwrap()
            .offset = Some(usize::MAX.to_string());
        assert!(parsed.validate_all_bounds().is_err());
    }

    fn make_prefix(pickle_size: u32, payload: u32, aligned: u32, str_len: u32) -> [u8; 16] {
        let mut buf = [0u8; 16];
        buf[0..4].copy_from_slice(&pickle_size.to_le_bytes());
        buf[4..8].copy_from_slice(&payload.to_le_bytes());
        buf[8..12].copy_from_slice(&aligned.to_le_bytes());
        buf[12..16].copy_from_slice(&str_len.to_le_bytes());
        buf
    }

    #[test]
    fn parse_pickle_header_prefix_enforces_ce_rs_4_and_64mib_cap() {
        // 合法最小头：str_len=2 ("{}"), pad=2, aligned=8, payload=12, data_base=20
        let ok = make_prefix(4, 12, 8, 2);
        let layout = parse_pickle_header_prefix(&ok, 20).unwrap();
        assert_eq!(layout.str_len, 2);
        assert_eq!(layout.json_end, 18);
        assert_eq!(layout.data_base_offset, 20);

        // 1. total_len < 16
        assert!(parse_pickle_header_prefix(&ok, 15).is_err());
        // 2. pickle_size != 4
        assert!(parse_pickle_header_prefix(&make_prefix(8, 12, 8, 2), 64).is_err());
        // 3. str_len > 64 MiB 上限（防 Seek 分配 OOM）
        let huge = (MAX_ASAR_HEADER_BYTES as u32) + 4;
        assert!(parse_pickle_header_prefix(&make_prefix(4, huge + 8, huge + 4, huge), u64::MAX).is_err());
        // 4. aligned_str_area_size < 4 + str_len
        assert!(parse_pickle_header_prefix(&make_prefix(4, 12, 5, 2), 64).is_err());
        // 5. header_payload_size < 4 + aligned_str_area_size
        assert!(parse_pickle_header_prefix(&make_prefix(4, 11, 8, 2), 64).is_err());
        // 6. CE-RS-4 经典反例：data_base_offset=16 < json_end=24
        let ce_rs_4 = make_prefix(4, 8, 8, 8);
        assert!(parse_pickle_header_prefix(&ce_rs_4, 1024).is_err());
        let mut raw_ce_rs_4 = ce_rs_4.to_vec();
        raw_ce_rs_4.extend_from_slice(br#"{"f":{}}"#);
        assert!(AsarArchive::parse(&raw_ce_rs_4).is_err());
        // 7. data_base_offset > total_len
        assert!(parse_pickle_header_prefix(&ok, 19).is_err());
    }

    #[test]
    fn repack_memory_and_streaming_are_byte_identical_and_preserve_ce_rs_3() {
        let base_dir = std::env::temp_dir().join(format!(
            "shittim_asar_stream_eq_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&base_dir);
        fs::create_dir_all(&base_dir).unwrap();

        let seed = build_test_asar(&[
            ("a.bin", b"AAAA1111"),
            ("b.bin", b"BBBB2222"),
            ("package.json", br#"{"version":"2.39.0"}"#),
            ("dist/loadingOverlay.js", b"console.log('orig');"),
            ("z.bin", b"ZZZZ9999"),
        ]);
        let mut parsed = AsarArchive::parse(&seed).unwrap();
        parsed.header.files.as_mut().unwrap().insert(
            "unpacked_dir".to_string(),
            AsarNode {
                files: Some(BTreeMap::new()),
                size: None,
                offset: None,
                unpacked: Some(true),
                executable: None,
                link: None,
                integrity: None,
                extra: BTreeMap::from([("keepMe".to_string(), serde_json::json!("ok"))]),
            },
        );
        let original_bytes = parsed.repack(&BTreeMap::new()).unwrap();

        let in_path = base_dir.join("in.asar");
        let out_path = base_dir.join("out.asar");
        fs::write(&in_path, &original_bytes).unwrap();

        let mut repl = BTreeMap::new();
        repl.insert(
            "dist/loadingOverlay.js".to_string(),
            b"console.log('stream-replaced-payload-v2');".to_vec(),
        );

        let mem_arc = AsarArchive::parse(&original_bytes).unwrap();
        let mem_repacked = mem_arc.repack(&repl).unwrap();

        let mut file_reader = AsarFileReader::open(&in_path).unwrap();
        assert!(file_reader.validate_all_bounds().is_ok());
        let (orig_hash, orig_len) = file_reader.sha256_all().unwrap();
        assert_eq!(orig_len, original_bytes.len() as u64);
        assert_eq!(orig_hash, hex::encode(Sha256::digest(&original_bytes)));

        let stream_sha256 = file_reader.repack_to_path(&repl, &out_path).unwrap();
        drop(file_reader);

        let disk_repacked = fs::read(&out_path).unwrap();
        assert_eq!(disk_repacked, mem_repacked);
        assert_eq!(stream_sha256, hex::encode(Sha256::digest(&disk_repacked)));

        let verified = AsarArchive::parse(&disk_repacked).unwrap();
        let dir = verified
            .header
            .files
            .as_ref()
            .unwrap()
            .get("unpacked_dir")
            .unwrap();
        assert_eq!(dir.unpacked, Some(true));
        assert_eq!(dir.extra.get("keepMe"), Some(&serde_json::json!("ok")));

        let _ = fs::remove_dir_all(&base_dir);
    }

    #[test]
    fn repack_recomputes_malformed_or_missing_integrity_and_reuses_valid() {
        let base_dir = std::env::temp_dir().join(format!(
            "shittim_asar_integrity_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&base_dir);
        fs::create_dir_all(&base_dir).unwrap();

        let raw = build_test_asar(&[
            ("valid.txt", b"valid-body"),
            ("none.txt", b"none-body"),
            ("bad_algo.txt", b"algo-body"),
            ("zero_bs.txt", b"zero-bs-body"),
            ("empty_blocks.txt", b"empty-blocks-body"),
        ]);
        let mut parsed = AsarArchive::parse(&raw).unwrap();
        let files = parsed.header.files.as_mut().unwrap();

        // 合法 integrity 写入可观测 sentinel，验证不会被重算
        let sentinel = "deadbeef".repeat(8);
        files.get_mut("valid.txt").unwrap().integrity = Some(FileIntegrity {
            algorithm: "SHA256".to_string(),
            hash: sentinel.clone(),
            block_size: ASAR_BLOCK_SIZE,
            blocks: vec![sentinel.clone()],
        });
        files.get_mut("none.txt").unwrap().integrity = None;
        files.get_mut("bad_algo.txt").unwrap().integrity = Some(FileIntegrity {
            algorithm: "MD5".to_string(),
            hash: "1234".to_string(),
            block_size: ASAR_BLOCK_SIZE,
            blocks: vec!["1234".to_string()],
        });
        files.get_mut("zero_bs.txt").unwrap().integrity = Some(FileIntegrity {
            algorithm: "SHA256".to_string(),
            hash: "1234".to_string(),
            block_size: 0,
            blocks: vec!["1234".to_string()],
        });
        files.get_mut("empty_blocks.txt").unwrap().integrity = Some(FileIntegrity {
            algorithm: "SHA256".to_string(),
            hash: "1234".to_string(),
            block_size: ASAR_BLOCK_SIZE,
            blocks: vec![],
        });

        let mem_out = parsed.repack(&BTreeMap::new()).unwrap();
        let verified = AsarArchive::parse(&mem_out).unwrap();
        let v_files = verified.header.files.as_ref().unwrap();
        assert_eq!(v_files["valid.txt"].integrity.as_ref().unwrap().hash, sentinel);
        assert_eq!(
            v_files["none.txt"].integrity.as_ref().unwrap().hash,
            compute_integrity(b"none-body").hash
        );
        assert_eq!(
            v_files["bad_algo.txt"].integrity.as_ref().unwrap().hash,
            compute_integrity(b"algo-body").hash
        );
        assert_eq!(
            v_files["zero_bs.txt"].integrity.as_ref().unwrap().hash,
            compute_integrity(b"zero-bs-body").hash
        );
        assert_eq!(
            v_files["empty_blocks.txt"].integrity.as_ref().unwrap().hash,
            compute_integrity(b"empty-blocks-body").hash
        );

        let _ = fs::remove_dir_all(&base_dir);
    }

    #[test]
    fn compute_integrity_single_pass_handles_empty_and_over_4mb() {
        // 0 字节单块兼容
        let empty = compute_integrity(&[]);
        assert_eq!(empty.blocks.len(), 1);
        assert_eq!(empty.blocks[0], empty.hash);
        let mut cursor_empty = std::io::Cursor::new(&[][..]);
        let empty_stream = compute_integrity_from_reader(&mut cursor_empty, 0).unwrap();
        assert_eq!(empty_stream.hash, empty.hash);
        assert_eq!(empty_stream.blocks, empty.blocks);

        // > 4MB（4 MiB + 12345 B）跨块单趟校验
        let total = ASAR_BLOCK_SIZE + 12_345;
        let payload: Vec<u8> = (0..total).map(|i| (i % 251) as u8).collect();
        let single_pass = compute_integrity(&payload);
        assert_eq!(single_pass.blocks.len(), 2);
        assert_eq!(single_pass.hash, hex::encode(Sha256::digest(&payload)));
        assert_eq!(
            single_pass.blocks[0],
            hex::encode(Sha256::digest(&payload[..ASAR_BLOCK_SIZE]))
        );
        assert_eq!(
            single_pass.blocks[1],
            hex::encode(Sha256::digest(&payload[ASAR_BLOCK_SIZE..]))
        );

        let mut cursor_big = std::io::Cursor::new(payload.as_slice());
        let stream_pass =
            compute_integrity_from_reader(&mut cursor_big, payload.len() as u64).unwrap();
        assert_eq!(stream_pass.hash, single_pass.hash);
        assert_eq!(stream_pass.blocks, single_pass.blocks);
        assert_eq!(stream_pass.block_size, ASAR_BLOCK_SIZE);
    }
}
