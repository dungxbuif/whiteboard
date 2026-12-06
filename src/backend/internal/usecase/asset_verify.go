package usecase

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"

	_ "golang.org/x/image/webp"

	"devtool/internal/domain"
)

// Keep decoded image memory bounded independently of the compressed byte cap.
// 4000x3000 images remain valid; a small decompression bomb does not.
const maxVerifiedRasterPixels = 24_000_000

type verifiedRaster struct {
	SHA256 string
	Width  int
	Height int
}

func verifyRasterUpload(data []byte, expected domain.AssetUploadRequest) (verifiedRaster, error) {
	if len(data) == 0 || int64(len(data)) > domain.MaxAssetBytes || int64(len(data)) != expected.ByteSize {
		return verifiedRaster{}, domain.ErrInvalidCapability
	}
	formatForMIME := map[string]string{
		"image/png": "png", "image/jpeg": "jpeg", "image/gif": "gif", "image/webp": "webp",
	}
	wantFormat, ok := formatForMIME[expected.MimeType]
	if !ok {
		return verifiedRaster{}, domain.ErrInvalidCapability
	}
	config, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || format != wantFormat || config.Width < 1 || config.Height < 1 ||
		config.Width > 32768 || config.Height > 32768 || config.Width > maxVerifiedRasterPixels/config.Height {
		return verifiedRaster{}, domain.ErrInvalidCapability
	}
	if expected.Width != nil && *expected.Width != config.Width || expected.Height != nil && *expected.Height != config.Height {
		return verifiedRaster{}, domain.ErrInvalidCapability
	}
	decoded, decodedFormat, err := image.Decode(bytes.NewReader(data))
	if err != nil || decodedFormat != wantFormat || decoded.Bounds().Dx() != config.Width || decoded.Bounds().Dy() != config.Height {
		return verifiedRaster{}, domain.ErrInvalidCapability
	}
	digest := sha256.Sum256(data)
	value := hex.EncodeToString(digest[:])
	if expected.SHA256 != nil && *expected.SHA256 != value {
		return verifiedRaster{}, domain.ErrInvalidCapability
	}
	return verifiedRaster{SHA256: value, Width: config.Width, Height: config.Height}, nil
}
