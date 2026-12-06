package usecase

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

func TestOfficialCatalogPinnedArtifacts(t *testing.T) {
	catalog, err := loadOfficialCatalog()
	if err != nil {
		t.Fatal(err)
	}
	if len(catalog.Items) != 5 {
		t.Fatalf("items=%d", len(catalog.Items))
	}
	supported := 0
	for _, item := range catalog.Items {
		content, err := officialCatalogContent(catalog.CatalogID, item.NativeItemID)
		if !item.Compatible {
			if err == nil {
				t.Fatal("unsupported accepted")
			}
			continue
		}
		if err != nil {
			t.Fatal(err)
		}
		supported++
		original, err := os.ReadFile(filepath.Join("../../../packages/diagram-kit/fixtures/official-catalog/generated", item.NativeItemID+".json"))
		if err != nil || !bytes.Equal(content, original) {
			t.Fatalf("artifact drift: %s %v", item.Name, err)
		}
		if validateLibraryContent(content) != nil {
			t.Fatalf("invalid native %s", item.Name)
		}
	}
	if supported != 3 {
		t.Fatalf("supported=%d", supported)
	}
	if _, err := officialCatalogContent("https://example.test", "73ztXLjcjqqvuzBxSEijT"); err == nil {
		t.Fatal("arbitrary catalog accepted")
	}
}

func TestOfficialCatalogRejectsTamperedAndImageContent(t *testing.T) {
	catalog, err := loadOfficialCatalog()
	if err != nil {
		t.Fatal(err)
	}
	item := catalog.Items[0]
	content, _ := officialCatalogContent(catalog.CatalogID, item.NativeItemID)
	if validateOfficialCatalogContent(catalog, item, append(content, ' ')) == nil {
		t.Fatal("hash mismatch accepted")
	}
	item.OutputSha256 = libraryDigest(validLibraryJSON())
	if validateOfficialCatalogContent(catalog, item, validLibraryJSON()) == nil {
		t.Fatal("wrong native ID accepted")
	}
	image := []byte(`{"type":"excalidrawlib","version":2,"libraryItems":[{"id":"` + item.NativeItemID + `","status":"published","created":1,"elements":[],"files":{"x":{}}}]}`)
	item.OutputSha256 = libraryDigest(image)
	if validateOfficialCatalogContent(catalog, item, image) == nil {
		t.Fatal("file content accepted")
	}
}
