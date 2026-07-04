# Load System.Drawing for image manipulation
Add-Type -AssemblyName System.Drawing

function Create-Icon {
    param(
        [int]$size,
        [string]$path
    )
    
    # Create bitmap and graphics object
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    
    # Enable high-quality drawing settings
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.Clear([System.Drawing.Color]::Transparent)
    
    # Draw background circular disc (Dark Slate: #0F172A / RGB 15, 23, 42)
    $brushBg = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(15, 23, 42))
    $g.FillEllipse($brushBg, 0, 0, $size, $size)
    
    # Draw blue circular border (Blue Accent: #3B82F6 / RGB 59, 130, 246)
    $borderWidth = [Math]::Max(1.0, $size * 0.08)
    $penBorder = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(59, 130, 246), $borderWidth)
    $offset = $borderWidth / 2.0
    $g.DrawEllipse($penBorder, $offset, $offset, ($size - $borderWidth), ($size - $borderWidth))
    
    # Draw a play symbol (triangle) in the center
    # Adjust position slightly to make it visually centered
    $p1 = New-Object System.Drawing.PointF(($size * 0.38), ($size * 0.28))
    $p2 = New-Object System.Drawing.PointF(($size * 0.72), ($size * 0.50))
    $p3 = New-Object System.Drawing.PointF(($size * 0.38), ($size * 0.72))
    $points = [System.Drawing.PointF[]]($p1, $p2, $p3)
    
    $brushTriangle = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(59, 130, 246))
    $g.FillPolygon($brushTriangle, $points)
    
    # Draw tiny decorative chat bubbles or white dots in the top left/right corner
    # to represent AI chat functionality. Let's place it at the top right.
    $brushDot = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 255))
    $dotSize = [Math]::Max(2.0, $size * 0.08)
    $g.FillEllipse($brushDot, ($size * 0.25), ($size * 0.18), $dotSize, $dotSize)
    $g.FillEllipse($brushDot, ($size * 0.65), ($size * 0.18), $dotSize, $dotSize)
    
    # Save the file as PNG
    $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    
    # Clean up resources
    $g.Dispose()
    $bmp.Dispose()
    $brushBg.Dispose()
    $penBorder.Dispose()
    $brushTriangle.Dispose()
    $brushDot.Dispose()
}

# Target directory
$destDir = "c:\Users\hg232\OneDrive\Desktop\youTube-plugin\icons"
if (-not (Test-Path $destDir)) {
    New-Item -ItemType Directory -Force -Path $destDir | Out-Null
}

# Generate standard Chrome extension sizes
Create-Icon 16 "$destDir\icon16.png"
Create-Icon 48 "$destDir\icon48.png"
Create-Icon 128 "$destDir\icon128.png"

Write-Host "Icons generated successfully at: $destDir"
