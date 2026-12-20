# Generates the Shelf app icon set: a cream page with an amber bookmark ribbon.
# Usage: powershell -ExecutionPolicy Bypass -File tools\make-icons.ps1
Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$assets = Join-Path $root 'assets'
$desktopBuild = Join-Path $root 'desktop\build'
New-Item -ItemType Directory -Force -Path $assets, $desktopBuild | Out-Null

$bgColor = [System.Drawing.ColorTranslator]::FromHtml('#2B2118')
$pageColor = [System.Drawing.ColorTranslator]::FromHtml('#FAF6EE')
$ribbonColor = [System.Drawing.ColorTranslator]::FromHtml('#E0A458')
$lineColor = [System.Drawing.ColorTranslator]::FromHtml('#D9CBB2')

function New-RoundedPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function New-QualityGraphics($bitmap) {
  $g = [System.Drawing.Graphics]::FromImage($bitmap)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  return $g
}

# Draws the mark on a 1024 canvas. Options: WithBackground, Monochrome.
function New-MarkBitmap([bool]$withBackground, [bool]$monochrome) {
  $bmp = New-Object System.Drawing.Bitmap(1024, 1024)
  $g = New-QualityGraphics $bmp

  if ($withBackground) {
    $g.Clear($bgColor)
  } else {
    $g.Clear([System.Drawing.Color]::Transparent)
  }

  $page = if ($monochrome) { [System.Drawing.Color]::White } else { $pageColor }
  $ribbon = if ($monochrome) { [System.Drawing.Color]::White } else { $ribbonColor }

  # Page
  $pagePath = New-RoundedPath 300 252 424 520 36
  $pageBrush = New-Object System.Drawing.SolidBrush($page)
  $g.FillPath($pageBrush, $pagePath)

  # Bookmark ribbon with a notched tail
  $ribbonPoints = @(
    (New-Object System.Drawing.PointF(448, 252)),
    (New-Object System.Drawing.PointF(576, 252)),
    (New-Object System.Drawing.PointF(576, 588)),
    (New-Object System.Drawing.PointF(512, 528)),
    (New-Object System.Drawing.PointF(448, 588))
  )
  $ribbonBrush = New-Object System.Drawing.SolidBrush($ribbon)
  $g.FillPolygon($ribbonBrush, $ribbonPoints)

  if (-not $monochrome) {
    $lineBrush = New-Object System.Drawing.SolidBrush($lineColor)
    foreach ($line in @(@(370, 640, 284, 20), @(370, 684, 220, 20), @(370, 728, 150, 20))) {
      $linePath = New-RoundedPath $line[0] $line[1] $line[2] $line[3] 10
      $g.FillPath($lineBrush, $linePath)
      $linePath.Dispose()
    }
    $lineBrush.Dispose()
  }

  $pagePath.Dispose(); $pageBrush.Dispose(); $ribbonBrush.Dispose()
  $g.Dispose()
  return $bmp
}

function Save-Scaled($bitmap, [int]$size, [string]$path) {
  $target = New-Object System.Drawing.Bitmap($size, $size)
  $g = New-QualityGraphics $target
  $g.Clear([System.Drawing.Color]::Transparent)
  $g.DrawImage($bitmap, 0, 0, $size, $size)
  $g.Dispose()
  $target.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $target.Dispose()
}

# --- Master icon (opaque background) ---------------------------------------
$master = New-MarkBitmap $true $false
$master.Save((Join-Path $assets 'icon.png'), [System.Drawing.Imaging.ImageFormat]::Png)

# --- Splash / favicon (transparent mark) -----------------------------------
$mark = New-MarkBitmap $false $false
Save-Scaled $mark 512 (Join-Path $assets 'splash-icon.png')
Save-Scaled $mark 48 (Join-Path $assets 'favicon.png')

# --- Android adaptive icon ------------------------------------------------
$foreground = New-MarkBitmap $false $false
Save-Scaled $foreground 432 (Join-Path $assets 'android-icon-foreground.png')

$background = New-Object System.Drawing.Bitmap(432, 432)
$bgGraphics = [System.Drawing.Graphics]::FromImage($background)
$bgGraphics.Clear($bgColor)
$bgGraphics.Dispose()
$background.Save((Join-Path $assets 'android-icon-background.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$background.Dispose()

$mono = New-MarkBitmap $false $true
Save-Scaled $mono 432 (Join-Path $assets 'android-icon-monochrome.png')

# --- Desktop .ico (PNG-compressed entries) ---------------------------------
$icoSizes = @(16, 32, 48, 64, 128, 256)
$tmpDir = Join-Path $env:TEMP ('shelf-icons-' + [guid]::NewGuid())
New-Item -ItemType Directory -Force -Path $tmpDir | Out-Null
$pngPaths = @()
foreach ($size in $icoSizes) {
  $pngPath = Join-Path $tmpDir ("icon-$size.png")
  Save-Scaled $master $size $pngPath
  $pngPaths += $pngPath
}

$entries = @()
foreach ($pngPath in $pngPaths) {
  $image = [System.Drawing.Image]::FromFile($pngPath)
  $entries += [pscustomobject]@{
    Size  = $image.Width
    Bytes = [System.IO.File]::ReadAllBytes($pngPath)
  }
  $image.Dispose()
}

$stream = New-Object System.IO.MemoryStream
$writer = New-Object System.IO.BinaryWriter($stream)
$writer.Write([UInt16]0)
$writer.Write([UInt16]1)
$writer.Write([UInt16]$entries.Count)
$offset = 6 + 16 * $entries.Count
foreach ($entry in $entries) {
  $dim = if ($entry.Size -ge 256) { 0 } else { $entry.Size }
  $writer.Write([Byte]$dim)
  $writer.Write([Byte]$dim)
  $writer.Write([Byte]0)
  $writer.Write([Byte]0)
  $writer.Write([UInt16]1)
  $writer.Write([UInt16]32)
  $writer.Write([UInt32]$entry.Bytes.Length)
  $writer.Write([UInt32]$offset)
  $offset += $entry.Bytes.Length
}
foreach ($entry in $entries) { $writer.Write($entry.Bytes) }
$writer.Flush()
[System.IO.File]::WriteAllBytes((Join-Path $desktopBuild 'icon.ico'), $stream.ToArray())
$writer.Dispose()

Remove-Item -Recurse -Force $tmpDir
$master.Dispose(); $mark.Dispose(); $foreground.Dispose(); $mono.Dispose()
Write-Output 'Icons generated: assets/icon.png, splash-icon.png, favicon.png, android adaptive set, desktop/build/icon.ico'
