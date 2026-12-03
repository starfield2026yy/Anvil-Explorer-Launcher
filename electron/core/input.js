// Windows 输入法干扰处理（Ctrl+空格 抢跳跃键）
//
// 只解绑窗口的输入法上下文是治不好的：Ctrl+Space 是系统级的中英切换热键，
// 由 TSF 在按键进入窗口之前就吞掉了，游戏根本收不到那一下空格。
// 所以启动时做三件事，游戏退出后全部还原：
//   1. 备份并临时清空 HKCU\Control Panel\Input Method\Hot Keys\00000010
//      （Ime/NonIme Toggle，就是 Ctrl+空格）的键值与虚拟键
//   2. 把 HKCU\Keyboard Layout\Toggle 的 Hotkey 设成 3（关闭输入法热键）
//   3. 游戏窗口出现后 ImmAssociateContext(hwnd, NULL)，并把这个窗口切到 0409 键盘布局
//
// 全部只影响当前用户，游戏退出（或显式点“恢复输入法热键”）就写回原值。
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const SCRIPT = `
param([int]$GamePid = 0, [string]$LogPath = '', [switch]$RestoreOnly, [switch]$ApplyOnly)

$ErrorActionPreference = 'SilentlyContinue'

function Write-Log([string]$m) {
  if (-not $LogPath) { return }
  try { Add-Content -LiteralPath $LogPath -Value ((Get-Date).ToString('o') + ' ' + $m) -Encoding UTF8 } catch {}
}

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class AelImeNative {
  [DllImport("imm32.dll")] public static extern IntPtr ImmAssociateContext(IntPtr hWnd, IntPtr hIMC);
  [DllImport("user32.dll", CharSet=CharSet.Auto)] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr LoadKeyboardLayout(string pwszKLID, uint Flags);
  [DllImport("user32.dll", CharSet=CharSet.Auto)]
  public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam, uint fuFlags, uint uTimeout, out IntPtr lpdwResult);
}
"@

$Hotkey = 'HKCU:\\Control Panel\\Input Method\\Hot Keys\\00000010'
$Toggle = 'HKCU:\\Keyboard Layout\\Toggle'
$BackupDir = if ($LogPath) { Split-Path -Parent $LogPath } else { $env:TEMP }
$Backup = Join-Path $BackupDir 'ime-hotkey-backup.json'

function HexToBytes([string]$h) {
  if (-not $h) { return $null }
  $h = $h -replace '[^0-9A-Fa-f]', ''
  if ($h.Length -lt 2) { return $null }
  if ($h.Length % 2 -eq 1) { $h = '0' + $h }
  $n = [int]($h.Length / 2)
  $b = New-Object byte[] $n
  for ($i = 0; $i -lt $n; $i++) { $b[$i] = [Convert]::ToByte($h.Substring($i * 2, 2), 16) }
  return $b
}

function BytesToHex($b) {
  if ($null -eq $b) { return '' }
  return (($b | ForEach-Object { $_.ToString('X2') }) -join '')
}

function Get-Bin([string]$name) {
  try {
    $v = (Get-ItemProperty -LiteralPath $Hotkey -Name $name).$name
    if ($v -is [byte[]]) { return (BytesToHex $v) }
  } catch {}
  return ''
}

function Set-Bin([string]$name, [byte[]]$value) {
  try {
    if (-not (Test-Path -LiteralPath $Hotkey)) { New-Item -Path $Hotkey -Force | Out-Null }
    New-ItemProperty -LiteralPath $Hotkey -Name $name -PropertyType Binary -Value $value -Force | Out-Null
  } catch {}
}

function Broadcast-Change {
  try {
    $r = [IntPtr]::Zero
    [AelImeNative]::SendMessageTimeout([IntPtr]0xFFFF, 0x1A, [IntPtr]::Zero, [IntPtr]::Zero, 2, 3000, [ref]$r) | Out-Null
  } catch {}
}

function Restore-Hotkeys {
  if (-not (Test-Path -LiteralPath $Backup)) { Write-Log 'no backup, nothing to restore'; return }
  try {
    $b = Get-Content -LiteralPath $Backup -Raw -Encoding UTF8 | ConvertFrom-Json
    $mod = HexToBytes $b.mod
    $vk = HexToBytes $b.vk
    if ($mod) { Set-Bin 'Key Modifiers' $mod }
    if ($vk) { Set-Bin 'Virtual Key' $vk }
    if (-not (Test-Path -LiteralPath $Toggle)) { New-Item -Path $Toggle -Force | Out-Null }
    foreach ($pair in @(@('Hotkey', $b.toggle), @('Language Hotkey', $b.toggleLang), @('Layout Hotkey', $b.toggleLayout))) {
      if ($pair[1]) { New-ItemProperty -LiteralPath $Toggle -Name $pair[0] -PropertyType String -Value ([string]$pair[1]) -Force | Out-Null }
    }
    Broadcast-Change
    Remove-Item -LiteralPath $Backup -Force
    Write-Log 'restored hotkeys'
  } catch { Write-Log ('restore failed: ' + $_.Exception.Message) }
}

if ($RestoreOnly) { Restore-Hotkeys; exit 0 }

function Get-Str([string]$name) {
  try { return [string](Get-ItemProperty -LiteralPath $Toggle -Name $name).$name } catch { return '' }
}

if (-not (Test-Path -LiteralPath $Backup)) {
    $obj = [ordered]@{
      mod = (Get-Bin 'Key Modifiers')
      vk = (Get-Bin 'Virtual Key')
      toggle = (Get-Str 'Hotkey')
      toggleLang = (Get-Str 'Language Hotkey')
      toggleLayout = (Get-Str 'Layout Hotkey')
    }
    try { ($obj | ConvertTo-Json -Compress) | Set-Content -LiteralPath $Backup -Encoding UTF8 } catch {}
}
Write-Log ('backup: mod=' + (Get-Bin 'Key Modifiers') + ' vk=' + (Get-Bin 'Virtual Key') + ' toggle=' + (Get-Str 'Hotkey'))

Set-Bin 'Key Modifiers' ([byte[]]@(0, 0, 0, 0))
Set-Bin 'Virtual Key' ([byte[]]@(0, 0, 0, 0))
try {
  if (-not (Test-Path -LiteralPath $Toggle)) { New-Item -Path $Toggle -Force | Out-Null }
  foreach ($name in @('Hotkey', 'Language Hotkey', 'Layout Hotkey')) {
    New-ItemProperty -LiteralPath $Toggle -Name $name -PropertyType String -Value '3' -Force | Out-Null
  }
} catch {}
Broadcast-Change
Write-Log 'disabled Ctrl+Space IME hotkey'
if ($ApplyOnly) { exit 0 }

$last = [IntPtr]::Zero
$seen = $false
while ($GamePid -gt 0) {
  $p = Get-Process -Id $GamePid -ErrorAction SilentlyContinue
  if (-not $p) { break }
  $h = [IntPtr]::Zero
  try { $h = [IntPtr]$p.MainWindowHandle } catch {}
  if ($h -ne [IntPtr]::Zero -and $h -ne $last) {
    try { [AelImeNative]::ImmAssociateContext($h, [IntPtr]::Zero) | Out-Null } catch {}
    try {
      $hkl = [AelImeNative]::LoadKeyboardLayout('00000409', 0x00000001)
      [AelImeNative]::PostMessage($h, 0x50, [IntPtr]::Zero, $hkl) | Out-Null
    } catch {}
    Write-Log ('window 0x' + $h.ToString('X') + ' detached from IME, layout -> 0409')
    $last = $h
    $seen = $true
  }
  Start-Sleep -Milliseconds 1500
}

if (-not $seen) { Write-Log 'game window never appeared' }
Restore-Hotkeys
Write-Log 'done'
`;

function dirOf(opts = {}) {
  const d = opts.dir || path.join(os.tmpdir(), 'ael-ime');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function writeScript(dir) {
  const ps1 = path.join(dir, 'ael-ime.ps1');
  fs.writeFileSync(ps1, SCRIPT, 'utf8');
  return ps1;
}

function attach(pid, log = () => {}, opts = {}) {
  if (process.platform !== 'win32' || !pid) return null;
  const dir = dirOf(opts);
  const logFile = path.join(dir, 'ime-latest.log');
  try { fs.writeFileSync(logFile, ''); } catch {}
  let ps1;
  try { ps1 = writeScript(dir); } catch (e) { log('输入法脚本写入失败：' + e.message); return null; }

  const child = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1, '-GamePid', String(pid), '-LogPath', logFile], {
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore'],
  });

  let announced = false;
  const tick = () => {
    try {
      const t = fs.readFileSync(logFile, 'utf8');
      if (!announced && (t.includes('detached from IME') || t.includes('disabled Ctrl+Space'))) {
        announced = true;
        log('已临时关闭 Ctrl+空格 的中英切换（游戏退出后自动还原），并解绑游戏窗口的输入法');
      }
      if (!announced && t.includes('game window never appeared')) {
        announced = true;
        log('输入法已处理，但没等到游戏窗口（可能还在启动，或窗口不是标准窗口）');
      }
    } catch {}
  };
  const timer = setInterval(tick, 2000);
  setTimeout(tick, 3000);
  child.on('error', (e) => log('输入法处理失败：' + e.message));
  child.on('exit', () => { clearInterval(timer); tick(); });
  return child;
}

function restore(opts = {}) {
  if (process.platform !== 'win32') return false;
  const dir = dirOf(opts);
  let ps1;
  try { ps1 = writeScript(dir); } catch { return false; }
  const child = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1, '-RestoreOnly', '-LogPath', path.join(dir, 'ime-latest.log')], {
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore'],
  });
  child.on('error', () => {});
  return true;
}

// 只在设置页点“立即关闭”时用：改完热键就走，不守游戏进程
function apply(opts = {}) {
  if (process.platform !== 'win32') return false;
  const dir = dirOf(opts);
  let ps1;
  try { ps1 = writeScript(dir); } catch { return false; }
  const child = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1, '-ApplyOnly', '-LogPath', path.join(dir, 'ime-latest.log')], {
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore'],
  });
  child.on('error', () => {});
  return true;
}

module.exports = { attach, restore, apply };
