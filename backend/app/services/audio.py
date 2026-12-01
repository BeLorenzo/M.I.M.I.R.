import asyncio
import re
import uuid
from datetime import datetime
from pathlib import Path

from fastapi import HTTPException, UploadFile, status

_CHUNK_SIZE = 1024 * 1024  # 1 MiB
_SAFE_EXT_RE = re.compile(r"^\.[a-z0-9]{1,8}$")


def _safe_extension(filename: str | None) -> str:
    if not filename:
        return ".bin"
    suffix = Path(filename).suffix.lower()
    if _SAFE_EXT_RE.match(suffix):
        return suffix
    return ".bin"


async def save_uploaded_audio(
    file: UploadFile,
    storage_root: Path,
    recording_id: uuid.UUID,
    max_mb: int,
) -> Path:
    """Stream an uploaded audio file to `<storage_root>/incoming/` enforcing size limits."""
    incoming_dir = storage_root / "incoming"
    incoming_dir.mkdir(parents=True, exist_ok=True)

    ext = _safe_extension(file.filename)
    dest_path = incoming_dir / f"{recording_id}{ext}"
    max_bytes = max_mb * 1024 * 1024
    total_bytes = 0

    try:
        with dest_path.open("wb") as out:
            while True:
                chunk = await file.read(_CHUNK_SIZE)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > max_bytes:
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail=f"Audio file exceeds maximum size of {max_mb} MB",
                    )
                out.write(chunk)
    except Exception:
        dest_path.unlink(missing_ok=True)
        raise

    if total_bytes == 0:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded audio file is empty",
        )

    return dest_path


def is_archived_opus_path(audio_path: Path, storage_root: Path) -> bool:
    """Return True if audio_path is already an archived .ogg file outside incoming/."""
    try:
        resolved = audio_path.resolve()
        incoming = (storage_root / "incoming").resolve()
        return resolved.suffix.lower() == ".ogg" and incoming not in resolved.parents
    except OSError:
        return False


async def _run_subprocess(cmd: list[str]) -> tuple[int, str, str]:
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout_bytes, stderr_bytes = await proc.communicate()
    return (
        proc.returncode or 0,
        stdout_bytes.decode("utf-8", errors="replace"),
        stderr_bytes.decode("utf-8", errors="replace"),
    )


async def transcode_to_opus(
    input_path: Path,
    storage_root: Path,
    recording_id: uuid.UUID,
    recorded_at: datetime,
) -> tuple[Path, int]:
    """Transcode input audio to 24 kbps mono 16kHz Opus OGG and probe duration."""
    if not input_path.exists():
        raise FileNotFoundError(f"Input audio file not found: {input_path}")

    month_dir = storage_root / recorded_at.strftime("%Y-%m")
    month_dir.mkdir(parents=True, exist_ok=True)
    output_path = month_dir / f"{recording_id}.ogg"

    rc, _stdout, stderr = await _run_subprocess(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(input_path),
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-c:a",
            "libopus",
            "-b:a",
            "24k",
            "-vbr",
            "on",
            "-application",
            "voip",
            "-f",
            "ogg",
            str(output_path),
        ]
    )
    if rc != 0:
        output_path.unlink(missing_ok=True)
        raise RuntimeError(f"FFmpeg Opus transcode failed (exit {rc}): {stderr.strip()}")

    rc_probe, stdout_probe, stderr_probe = await _run_subprocess(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(output_path),
        ]
    )
    duration_sec = 0
    if rc_probe == 0 and stdout_probe.strip():
        try:
            raw_dur = float(stdout_probe.strip())
            duration_sec = max(1, round(raw_dur)) if raw_dur > 0 else 0
        except ValueError:
            duration_sec = 0
    elif rc_probe != 0:
        raise RuntimeError(f"ffprobe failed (exit {rc_probe}): {stderr_probe.strip()}")

    incoming_dir = (storage_root / "incoming").resolve()
    try:
        resolved_in = input_path.resolve()
        if resolved_in != output_path.resolve() and incoming_dir in resolved_in.parents:
            resolved_in.unlink(missing_ok=True)
    except OSError:
        pass

    return output_path, duration_sec
