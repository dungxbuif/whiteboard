package usecase

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"strings"
	"testing"

	"devtool/internal/domain"
)

func testPNG(t *testing.T, width, height int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	img.Set(0, 0, color.RGBA{R: 255, A: 255})
	var out bytes.Buffer
	if err := png.Encode(&out, img); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func TestVerifyRasterUploadRejectsCorruptPNGChecksum(t *testing.T) {
	const encoded = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aTRsAAAAASUVORK5CYII="
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := verifyRasterUpload(data, domain.AssetUploadRequest{FileID: "fixture", MimeType: "image/png", ByteSize: int64(len(data))}); err == nil {
		t.Fatal("corrupt PNG checksum was accepted")
	}
}

func TestVerifyRasterUpload(t *testing.T) {
	data := testPNG(t, 7, 11)
	width, height := 7, 11
	request := domain.AssetUploadRequest{FileID: "raster", MimeType: "image/png", ByteSize: int64(len(data)), Width: &width, Height: &height}
	got, err := verifyRasterUpload(data, request)
	if err != nil || got.Width != width || got.Height != height || len(got.SHA256) != 64 {
		t.Fatalf("verified raster=%+v err=%v", got, err)
	}
	wrongHash := strings.Repeat("0", 64)
	for name, mutate := range map[string]func(*domain.AssetUploadRequest, *[]byte){
		"wrong declared mime": func(r *domain.AssetUploadRequest, _ *[]byte) { r.MimeType = "image/jpeg" },
		"wrong declared bytes": func(r *domain.AssetUploadRequest, _ *[]byte) { r.ByteSize++ },
		"wrong declared width": func(r *domain.AssetUploadRequest, _ *[]byte) { bad := 8; r.Width = &bad },
		"wrong declared digest": func(r *domain.AssetUploadRequest, _ *[]byte) { r.SHA256 = &wrongHash },
		"truncated image": func(r *domain.AssetUploadRequest, b *[]byte) { *b = (*b)[:len(*b)-10]; r.ByteSize = int64(len(*b)) },
		"oversize bytes": func(r *domain.AssetUploadRequest, b *[]byte) { *b = bytes.Repeat([]byte{0}, int(domain.MaxAssetBytes)+1); r.ByteSize = int64(len(*b)) },
	} {
		t.Run(name, func(t *testing.T) {
		copyRequest, copyData := request, append([]byte(nil), data...)
		mutate(&copyRequest, &copyData)
		if _, err := verifyRasterUpload(copyData, copyRequest); err == nil {
			t.Fatal("invalid raster accepted")
		}
		})
	}
}
