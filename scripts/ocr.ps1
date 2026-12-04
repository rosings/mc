# OCR every PNG in a folder with the built-in Windows OCR engine (Windows PowerShell 5.1).
# Writes <name>.json next to each image: [{ "t": text, "x": left, "y": top, "h": height }, ...]
# Usage: powershell -ExecutionPolicy Bypass -File scripts\ocr.ps1 <folder>
param([Parameter(Mandatory = $true)][string]$Folder)

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]

function Wait-WinRt($op, [type]$resultType) {
    $task = $asTaskGeneric.MakeGenericMethod($resultType).Invoke($null, @($op))
    $task.Wait(-1) | Out-Null
    $task.Result
}

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('en-US'))

Get-ChildItem -Path $Folder -Filter *.png | Sort-Object Name | ForEach-Object {
    $out = [IO.Path]::ChangeExtension($_.FullName, '.json')
    if (Test-Path $out) { return }
    $file = Wait-WinRt ([Windows.Storage.StorageFile]::GetFileFromPathAsync($_.FullName)) ([Windows.Storage.StorageFile])
    $stream = Wait-WinRt ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $decoder = Wait-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Wait-WinRt ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Wait-WinRt ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    $lines = foreach ($line in $result.Lines) {
        $x = [double]::MaxValue; $y = [double]::MaxValue; $h = 0.0
        foreach ($w in $line.Words) {
            $r = $w.BoundingRect
            if ($r.X -lt $x) { $x = $r.X }
            if ($r.Y -lt $y) { $y = $r.Y }
            if ($r.Height -gt $h) { $h = $r.Height }
        }
        [pscustomobject]@{ t = $line.Text; x = [int]$x; y = [int]$y; h = [int]$h }
    }
    $stream.Dispose()
    ConvertTo-Json -InputObject @($lines) -Depth 3 | Out-File -FilePath $out -Encoding utf8
    Write-Output "$($_.Name): $(@($lines).Count) lines"
}
