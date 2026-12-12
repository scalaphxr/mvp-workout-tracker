$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class ExpoGoWindow {
    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr window, int command);
}
'@
[Windows.Forms.Application]::EnableVisualStyles()

$root = Split-Path -Parent $PSScriptRoot
$hash = [Security.Cryptography.SHA256]::Create()
$rootKey = [BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($root.ToLowerInvariant())))
$hash.Dispose()
$created = $false
$mutex = [Threading.Mutex]::new($true, "Local\MVP-Expo-Go-$rootKey", [ref]$created)
if (!$created) {
    $mutex.Dispose()
    return
}

$form = [Windows.Forms.Form]::new()
$form.Text = 'MVP · Expo Go'
$form.ClientSize = [Drawing.Size]::new(362, 440)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.AutoScaleMode = 'Dpi'
$form.BackColor = [Drawing.Color]::White
$form.Font = [Drawing.Font]::new('Segoe UI', 10)
$form.Add_Shown({
    # WScript hides PowerShell at launch. Show the dialog explicitly on that desktop.
    [void][ExpoGoWindow]::ShowWindow($form.Handle, 5)
    if (!$state.Process) { Start-Expo }
})

$status = [Windows.Forms.Label]::new()
$status.SetBounds(18, 12, 326, 46)
$status.TextAlign = 'MiddleCenter'
$status.Text = 'Остановлено'

$qr = [Windows.Forms.PictureBox]::new()
$qr.SetBounds(55, 60, 252, 252)
$qr.SizeMode = 'Zoom'
$qr.AccessibleName = 'QR-код Expo Go'

$details = [Windows.Forms.TextBox]::new()
$details.SetBounds(18, 320, 326, 26)
$details.ReadOnly = $true
$details.TextAlign = 'Center'
$details.AccessibleName = 'Адрес Expo Go или путь к журналу'
$details.Visible = $false

$loginLabel = [Windows.Forms.Label]::new()
$loginLabel.SetBounds(18, 354, 96, 26)
$loginLabel.TextAlign = 'MiddleLeft'
$loginLabel.Text = 'Код входа'
$loginLabel.Visible = $false

$loginCode = [Windows.Forms.TextBox]::new()
$loginCode.SetBounds(116, 354, 228, 26)
$loginCode.ReadOnly = $true
$loginCode.TextAlign = 'Center'
$loginCode.AccessibleName = 'Код входа в приложение'
$loginCode.Visible = $false

$toggle = [Windows.Forms.Button]::new()
$toggle.SetBounds(18, 388, 326, 38)
$toggle.Text = 'Запустить'
$form.AcceptButton = $toggle
$form.Controls.AddRange(@($status, $qr, $details, $loginLabel, $loginCode, $toggle))

$timer = [Windows.Forms.Timer]::new()
$timer.Interval = 250
$state = @{
    Process = $null
    RunDir = $null
    StopAt = $null
    Closing = $false
    Ready = $false
    CodeExpiresAt = 0
}

function Clear-LoginCode {
    $loginLabel.Visible = $false
    $loginCode.Visible = $false
    $loginCode.Clear()
    $state.CodeExpiresAt = 0
}

function Update-LoginCode {
    $loginLabel.Visible = $true
    $loginCode.Visible = $true
    if (![IO.File]::Exists((Join-Path $state.RunDir 'login-code-enabled'))) {
        $state.CodeExpiresAt = 0
        $loginCode.Text = 'Проверьте почту или консоль API'
        return
    }

    $codePath = Join-Path $state.RunDir 'login-code'
    $readPath = "$codePath.read"
    if ([IO.File]::Exists($codePath)) {
        $claimed = $false
        try {
            # Claim this update without deleting a newer code published during the read.
            [IO.File]::Move($codePath, $readPath)
            $claimed = $true
            $delivery = [IO.File]::ReadAllText($readPath) | ConvertFrom-Json
            if ($delivery.code -cmatch '^[0-9]{6}$') {
                $state.CodeExpiresAt = [long]$delivery.expiresAt
                $loginCode.Text = $delivery.code
            }
        } catch [IO.IOException] {
            # Try again on the next tick if the file is temporarily busy.
        } finally {
            if ($claimed) { [IO.File]::Delete($readPath) }
        }
    }

    if ($state.CodeExpiresAt -le [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) {
        $loginCode.Text = 'Запросите код в приложении'
    }
}

function Clear-Qr {
    if ($qr.Image) {
        $image = $qr.Image
        $qr.Image = $null
        $image.Dispose()
    }
}

function Show-ErrorLog {
    $status.Text = 'Ошибка. Подробности в журнале.'
    $details.Text = Join-Path $state.RunDir 'launcher.log'
    $details.Visible = $true
}

function Start-Expo {
    $state.RunDir = Join-Path $root ('.data\expo-go\' + [Guid]::NewGuid().ToString('N'))
    $details.Visible = $false
    $status.Text = 'Запускаю API и Expo Go…'
    $toggle.Text = 'Остановить'
    try {
        [void][IO.Directory]::CreateDirectory($state.RunDir)
        $start = [Diagnostics.ProcessStartInfo]::new()
        $start.FileName = $env:ComSpec
        $start.Arguments = '/d /c scripts\expo-go-worker.cmd'
        $start.WorkingDirectory = $root
        $start.UseShellExecute = $false
        $start.CreateNoWindow = $true
        $start.EnvironmentVariables['MVP_EXPO_GO_RUN_DIR'] = $state.RunDir
        $state.Process = [Diagnostics.Process]::Start($start)
        $timer.Start()
    } catch {
        $status.Text = 'Не удалось запустить Expo Go.'
        $details.Text = $_.Exception.Message
        $details.Visible = $true
        $toggle.Text = 'Запустить'
    }
}

function Stop-Expo {
    if ($state.StopAt) { return }
    [IO.File]::WriteAllText((Join-Path $state.RunDir 'stop'), '')
    $state.StopAt = [DateTime]::UtcNow
    $status.Text = 'Останавливаю…'
    $toggle.Enabled = $false
    $details.Visible = $false
    Clear-Qr
    Clear-LoginCode
}

$toggle.Add_Click({
    if ($state.Process) { Stop-Expo } else { Start-Expo }
})

$timer.Add_Tick({
    if ($state.Process.HasExited) {
        $exitCode = $state.Process.ExitCode
        $wasStopping = $null -ne $state.StopAt
        $state.Process.Dispose()
        $state.Process = $null
        $state.StopAt = $null
        $state.Ready = $false
        $timer.Stop()
        Clear-Qr
        Clear-LoginCode
        if ($state.Closing) { $form.Close(); return }
        $toggle.Enabled = $true
        $toggle.Text = 'Запустить'
        $details.Visible = $false
        $status.Text = 'Остановлено'
        if ($exitCode -ne 0 -and !$wasStopping) { Show-ErrorLog }
        return
    }

    if ($state.StopAt) {
        if (([DateTime]::UtcNow - $state.StopAt).TotalSeconds -gt 20) {
            # Also handles cancellation while pnpm is still fetching Node.js.
            Start-Process -FilePath 'taskkill.exe' -ArgumentList @('/pid', $state.Process.Id, '/t', '/f') -WindowStyle Hidden
            $state.StopAt = [DateTime]::UtcNow
        }
        return
    }

    $ready = Join-Path $state.RunDir 'ready'
    if (!$state.Ready -and [IO.File]::Exists($ready)) {
        $image = [Drawing.Image]::FromFile((Join-Path $state.RunDir 'qr.png'))
        try { $qr.Image = [Drawing.Bitmap]::new($image) } finally { $image.Dispose() }
        $state.Ready = $true
        $status.Text = "Отсканируйте QR-код.`nНе закрывайте это окно: оно держит серверы запущенными."
        $details.Text = [IO.File]::ReadAllText($ready)
        $details.Visible = $true
    }
    if ($state.Ready) { Update-LoginCode }
})

$form.Add_FormClosing({
    param($sender, $eventArgs)
    if ($state.Process) {
        $eventArgs.Cancel = $true
        $state.Closing = $true
        Stop-Expo
    }
})

try {
    [void]$form.ShowDialog()
} finally {
    $timer.Dispose()
    Clear-Qr
    $form.Dispose()
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
