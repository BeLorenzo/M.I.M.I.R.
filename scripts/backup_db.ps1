<#
.SYNOPSIS
Creates a compressed PostgreSQL backup (.sql.gz) in BACKUP_STORAGE_PATH with retention pruning.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $RepoRoot ".env"

$EnvMap = @{}
if (Test-Path $EnvFile) {
    foreach ($line in Get-Content $EnvFile) {
        $trimmed = $line.Trim()
        if (-not $trimmed -or $trimmed.StartsWith("#")) { continue }
        $idx = $trimmed.IndexOf("=")
        if ($idx -lt 1) { continue }
        $key = $trimmed.Substring(0, $idx).Trim()
        $val = $trimmed.Substring($idx + 1).Trim()
        $EnvMap[$key] = $val
    }
}

$PostgresDb = if ($EnvMap["POSTGRES_DB"]) { $EnvMap["POSTGRES_DB"] } else { "mimir" }
$PostgresUser = if ($EnvMap["POSTGRES_USER"]) { $EnvMap["POSTGRES_USER"] } else { "mimir" }
$BackupRawPath = if ($EnvMap["BACKUP_STORAGE_PATH"]) { $EnvMap["BACKUP_STORAGE_PATH"] } else { "./data/backups" }
$RetentionDays = if ($EnvMap["BACKUP_RETENTION_DAYS"]) { [int]$EnvMap["BACKUP_RETENTION_DAYS"] } else { 30 }

if ([System.IO.Path]::IsPathRooted($BackupRawPath)) {
    $BackupDir = $BackupRawPath
} else {
    $BackupDir = Join-Path $RepoRoot ($BackupRawPath -replace '^\.[\\/]', '')
}

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

$Timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$TmpSql = Join-Path $BackupDir ".mimir_$Timestamp.sql.tmp"
$TmpGz = Join-Path $BackupDir ".mimir_$Timestamp.sql.gz.tmp"
$FinalGz = Join-Path $BackupDir "mimir_$Timestamp.sql.gz"

try {
    $ComposeFile = Join-Path $RepoRoot "docker-compose.yml"
    $DumpCmd = "docker compose -f `"$ComposeFile`" exec -T db pg_dump -U `"$PostgresUser`" -d `"$PostgresDb`" --clean --if-exists --no-owner --no-privileges > `"$TmpSql`""
    cmd /c $DumpCmd
    if ($LASTEXITCODE -ne 0) {
        throw "pg_dump failed with exit code $LASTEXITCODE"
    }

    $inStream = [System.IO.File]::OpenRead($TmpSql)
    try {
        $outStream = [System.IO.File]::Create($TmpGz)
        try {
            $gzipStream = New-Object System.IO.Compression.GzipStream($outStream, [System.IO.Compression.CompressionLevel]::Optimal)
            try {
                $inStream.CopyTo($gzipStream)
            } finally {
                $gzipStream.Dispose()
            }
        } finally {
            $outStream.Dispose()
        }
    } finally {
        $inStream.Dispose()
    }

    # Verify gzip stream integrity by reading back
    $verifyIn = [System.IO.File]::OpenRead($TmpGz)
    try {
        $verifyGz = New-Object System.IO.Compression.GzipStream($verifyIn, [System.IO.Compression.CompressionMode]::Decompress)
        try {
            $nullOut = [System.IO.Stream]::Null
            $verifyGz.CopyTo($nullOut)
        } finally {
            $verifyGz.Dispose()
        }
    } finally {
        $verifyIn.Dispose()
    }

    Move-Item -Force $TmpGz $FinalGz
} finally {
    Remove-Item -Force -ErrorAction SilentlyContinue $TmpSql, $TmpGz
}

$Cutoff = (Get-Date).AddDays(-$RetentionDays)
Get-ChildItem -Path $BackupDir -Filter "mimir_*.sql.gz" -File |
    Where-Object { $_.LastWriteTime -lt $Cutoff } |
    Remove-Item -Force

$FileInfo = Get-Item $FinalGz
Write-Output ("Backup created: {0} ({1:N0} bytes)" -f $FinalGz, $FileInfo.Length)
