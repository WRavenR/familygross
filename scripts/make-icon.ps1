# Рисует PNG-иконки приложения (для просмотра) и .dib-записи для сборки build/icon.ico.
# Запуск: npm run icon (или powershell -NoProfile -File scripts/make-icon.ps1)
# Нужен System.Drawing (входит в Windows). sizes: 256/48/32/16.
Add-Type -AssemblyName System.Drawing

$sizes = @(256, 48, 32, 16)
$outDir = Join-Path $PSScriptRoot '..\tmp\icon'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$colorTop = [System.Drawing.Color]::FromArgb(255, 47, 122, 110)   # #2F7A6E
$colorBottom = [System.Drawing.Color]::FromArgb(255, 31, 58, 95)  # #1F3A5F
$white = [System.Drawing.Color]::FromArgb(255, 255, 255, 255)
# Знак рубля задаётся кодом точки, чтобы не зависеть от кодировки чтения скрипта.
$ruble = [string][char]0x20BD

foreach ($size in $sizes) {
  $bmp = New-Object System.Drawing.Bitmap ($size, $size)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)

  $rect = New-Object System.Drawing.Rectangle 0, 0, $size, $size
  $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, $colorTop, $colorBottom, 45)
  $radius = [Math]::Max(2, [int]($size * 0.22))
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $radius * 2
  $path.AddArc(0, 0, $d, $d, 180, 90)
  $path.AddArc($size - $d, 0, $d, $d, 270, 90)
  $path.AddArc($size - $d, $size - $d, $d, $d, 0, 90)
  $path.AddArc(0, $size - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  $g.FillPath($brush, $path)

  #Glyph задаётся кодом точки выше; шрифт Segoe UI Bold, центрируется по метрике строки.
  $fontSize = [single][Math]::Max(6, [int]($size * 0.46))
  $font = New-Object System.Drawing.Font([string]'Segoe UI', $fontSize, [System.Drawing.FontStyle]::Bold)
  $textBrush = New-Object System.Drawing.SolidBrush($white)
  $em = $g.MeasureString($ruble, $font)
  $x = [single](($size - $em.Width) / 2)
  $y = [single](($size - $em.Height) / 2)
  $g.DrawString($ruble, $font, $textBrush, $x, $y)

  $pngPath = Join-Path $outDir "icon-$size.png"
  $dibPath = Join-Path $outDir "icon-$size.dib"
  $bmp.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)

  # .dib пишется вручную: BITMAPINFOHEADER + BGRA-пиксели + AND-масша.
  # makensis читает ICO только как BMP/DIB и отвергает PNG-записи; GDI+ BMP-кодировщик
  # теряет альфу (скруглённые углы стали бы чёрными), поэтому пиксели берутся из LockBits,
  # а прозрачность переносится в AND-масшу (1 = пиксель не виден).
  $rectFull = New-Object System.Drawing.Rectangle 0, 0, $size, $size
  $locked = $bmp.LockBits($rectFull, [System.Drawing.Imaging.ImageLockMode]::ReadWrite, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $stride = $locked.Stride
  $buf = New-Object byte[] ($stride * $size)
  [System.Runtime.InteropServices.Marshal]::Copy($locked.Scan0, $buf, 0, $stride * $size)
  $bmp.UnlockBits($locked)

  $ms = New-Object System.IO.MemoryStream
  $bw = New-Object System.IO.BinaryWriter($ms)
  $bw.Write([int]40)            # размер BITMAPINFOHEADER
  $bw.Write([int]$size)         # ширина
  $bw.Write([int]($size * 2))   # высота в ICO = пиксели + маска
  $bw.Write([byte[]]@(1, 0))    # planes (2 байта)
  $bw.Write([byte[]]@(32, 0))   # бит на пиксель (2 байта)
  $bw.Write([int]0)             # compression = BI_RGB
  $bw.Write([int]0)             # imageSize (не обязателен)
  $bw.Write([int]0)             # xppelsPerMeter
  $bw.Write([int]0)             # yppelsPerMeter
  $bw.Write([int]0)             # colorsImportant
  $bw.Write($buf)               # строки снизу вверх — как требует BMP-запись ICO

  $maskRowBytes = [int][Math]::Ceiling($size / 8)
  $maskStride = [int][Math]::Ceiling($maskRowBytes / 4) * 4
  for ($row = 0; $row -lt $size; $row++) {
    $maskRow = New-Object byte[] $maskStride
    for ($col = 0; $col -lt $size; $col++) {
      $alpha = $buf[$row * $stride + $col * 4 + 3]
      if ($alpha -eq 0) {
        $maskRow[[int][Math]::Floor($col / 8)] = $maskRow[[int][Math]::Floor($col / 8)] -bor ([int][Math]::Pow(2, $col % 8))
      }
    }
    $bw.Write($maskRow)
  }
  $bytes = $ms.ToArray()
  $bw.Close(); $ms.Close(); $bw.Dispose(); $ms.Dispose()
  [System.IO.File]::WriteAllBytes($dibPath, $bytes)

  $g.Dispose(); $font.Dispose(); $textBrush.Dispose(); $path.Dispose(); $brush.Dispose(); $bmp.Dispose()
  "создан $pngPath и $dibPath"
}
