# Test files tagged with a location

Small photos and videos with a made-up location (12.3456 N, 65.4321 E, out
in the Arabian Sea) and other metadata, for `tests/unit/phonePosting.test.js`, which checks that the
phone posting script removes it. Made with ffmpeg and
[exiftool](https://exiftool.org):

```bash
ffmpeg -f lavfi -i testsrc=size=48x32 -frames:v 1 photo.jpg
ffmpeg -f lavfi -i testsrc=size=48x32 -frames:v 1 photo.png
ffmpeg -f lavfi -i testsrc=size=48x32 -frames:v 1 -c:v libwebp photo.webp
ffmpeg -f lavfi -i testsrc=duration=1:size=64x48:rate=5 -pix_fmt yuv420p -c:v libx264 android.mp4
ffmpeg -f lavfi -i testsrc=duration=1:size=64x48:rate=5 -pix_fmt yuv420p -c:v libx264 apple.mov
ffmpeg -f lavfi -i testsrc=duration=1:size=80x60:rate=5 animated.gif   # nothing to remove

GPS='-GPSLatitude=12.3456 -GPSLatitudeRef=N -GPSLongitude=65.4321 -GPSLongitudeRef=E'
XMP='-XMP:GPSLatitude=12.3456N -XMP:GPSLongitude=65.4321E'
exiftool $GPS $XMP -Orientation#=6 -Make=TestPhone -IPTC:City=Testville photo.jpg
exiftool $GPS $XMP -Make=TestPhone photo.png
exiftool $GPS $XMP -Make=TestPhone photo.webp
exiftool -UserData:GPSCoordinates="12.3456 N, 65.4321 E" android.mp4   # Android's ©xyz
exiftool -Keys:GPSCoordinates="12.3456 N, 65.4321 E" $XMP apple.mov   # iPhone's location key
```

To check a cleaned file by hand: `exiftool -a -G1 "-*GPS*" "-*Location*" file`.
