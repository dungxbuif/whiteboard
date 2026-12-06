package postgres

import (
	"context"
	"devtool/internal/domain"
	"devtool/internal/usecase"
	"encoding/json"
	"errors"
	"os"
	"sync"
	"testing"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

func catalogFixture(t *testing.T) (*gorm.DB, *usecase.LibraryService, uuid.UUID, uuid.UUID, uuid.UUID) {
	t.Helper()
	db := accessTestDB(t, 65)
	owner, member, w := accessFixture(t, db)
	mustExec(t, db, "INSERT INTO workspace_members(workspace_id,user_id,role) VALUES (?,?,'editor')", w, member)
	mustExec(t, db, "UPDATE workspace_feature_policies SET libraries_enabled=true WHERE workspace_id=?", w)
	access, err := usecase.NewAccessService(NewAccessRepository(db))
	if err != nil {
		t.Fatal(err)
	}
	service := usecase.NewLibraryService(NewLibraryRepository(db), usecase.NewFeatureService(NewFeatureRepository(db), access), access, nil, nil)
	return db, service, owner, member, w
}
func catalogInput() domain.CatalogInstallInput {
	return domain.CatalogInstallInput{CatalogID: "excalidraw-network-elements", NativeItemID: "73ztXLjcjqqvuzBxSEijT", RequestID: uuid.New()}
}
func catalogCounts(t *testing.T, db *gorm.DB, want int64) {
	t.Helper()
	for _, table := range []string{"library_items", "library_revisions", "library_catalog_provenance", "library_catalog_receipts", "library_catalog_audit"} {
		var n int64
		if err := db.Table(table).Count(&n).Error; err != nil || n != want {
			t.Fatalf("%s count=%d want=%d err=%v", table, n, want, err)
		}
	}
}
func TestCatalogInstallOwnerRetryProvenanceAndConflicts(t *testing.T) {
	db, service, owner, _, w := catalogFixture(t)
	ctx := context.Background()
	p := domain.UserPrincipal(owner)
	in := catalogInput()
	first, err := service.InstallCatalog(ctx, p, w, in)
	if err != nil {
		t.Fatal(err)
	}
	again, err := service.InstallCatalog(ctx, p, w, in)
	if err != nil || again.Item.ID != first.Item.ID {
		t.Fatalf("retry=%+v err=%v", again, err)
	}
	if first.Provenance.OutputSha256 != "e6fdc99b46bb785705723b932d36f5de5ec794e26889d2db7dfca4e7d6f0e886" || first.Provenance.PrincipalID != owner.String() {
		t.Fatalf("provenance=%+v", first.Provenance)
	}
	changed := in
	changed.NativeItemID = "21i78QthxO5cd9Y-hppnm"
	if _, err = service.InstallCatalog(ctx, p, w, changed); !errors.Is(err, domain.ErrRequestIDReused) {
		t.Fatalf("changed=%v", err)
	}
	in.RequestID = uuid.New()
	if _, err = service.InstallCatalog(ctx, p, w, in); !errors.Is(err, domain.ErrLibraryNameConflict) {
		t.Fatalf("name=%v", err)
	}
	catalogCounts(t, db, 1)
	revision, err := service.GetRevision(ctx, p, w, first.Item.ID, 1)
	if err != nil {
		t.Fatal(err)
	}
	var value map[string]any
	if json.Unmarshal(revision.Content, &value) != nil {
		t.Fatal("invalid stored native")
	}
}
func TestCatalogInstallAuthorityBeforeReplay(t *testing.T) {
	db, service, owner, member, w := catalogFixture(t)
	ctx := context.Background()
	in := catalogInput()
	p := domain.UserPrincipal(owner)
	if _, err := service.InstallCatalog(ctx, p, w, in); err != nil {
		t.Fatal(err)
	}
	for _, principal := range []domain.Principal{domain.UserPrincipal(member), domain.UserPrincipal(uuid.New()), {}, {Kind: domain.PrincipalAgent, ID: uuid.NewString(), UserID: &owner}} {
		if _, err := service.InstallCatalog(ctx, principal, w, in); err == nil {
			t.Fatal("unauthorized install/replay")
		}
	}
	if _, err := service.InstallCatalog(ctx, p, uuid.New(), in); err == nil {
		t.Fatal("foreign workspace accepted")
	}
	mustExec(t, db, "UPDATE workspace_feature_policies SET libraries_enabled=false WHERE workspace_id=?", w)
	if _, err := service.InstallCatalog(ctx, p, w, in); !errors.Is(err, domain.ErrFeatureDisabled) {
		t.Fatalf("disabled replay=%v", err)
	}
	mustExec(t, db, "UPDATE workspace_feature_policies SET libraries_enabled=true WHERE workspace_id=?", w)
	mustExec(t, db, "UPDATE workspace_members SET role='editor' WHERE workspace_id=? AND user_id=?", w, owner)
	if _, err := service.InstallCatalog(ctx, p, w, in); err == nil {
		t.Fatal("demoted replay accepted")
	}
	catalogCounts(t, db, 1)
}
func TestCatalogConcurrentInstallAndAuditRollback(t *testing.T) {
	db, service, owner, _, w := catalogFixture(t)
	ctx := context.Background()
	in := catalogInput()
	p := domain.UserPrincipal(owner)
	var wg sync.WaitGroup
	results := make(chan domain.CatalogInstallResult, 2)
	errs := make(chan error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			result, err := service.InstallCatalog(ctx, p, w, in)
			results <- result
			errs <- err
		}()
	}
	wg.Wait()
	close(errs)
	close(results)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	var id uuid.UUID
	for result := range results {
		if id != uuid.Nil && id != result.Item.ID {
			t.Fatal("duplicate install")
		}
		id = result.Item.ID
	}
	catalogCounts(t, db, 1)
	mustExec(t, db, `CREATE FUNCTION fail_catalog_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'audit unavailable'; END $$; CREATE TRIGGER fail_catalog_audit BEFORE INSERT ON library_catalog_audit FOR EACH ROW EXECUTE FUNCTION fail_catalog_audit()`)
	in.NativeItemID = "21i78QthxO5cd9Y-hppnm"
	in.RequestID = uuid.New()
	if _, err := service.InstallCatalog(ctx, p, w, in); err == nil {
		t.Fatal("audit failure committed")
	}
	catalogCounts(t, db, 1)
}
func TestCatalogUnsupportedAndGuardedDown(t *testing.T) {
	db, service, owner, _, w := catalogFixture(t)
	ctx := context.Background()
	p := domain.UserPrincipal(owner)
	for _, id := range []string{"ambnHQicQ1lKRNx2kvUZc", "fKWJDt6rwBoRszSNRf4L4", "unknown"} {
		in := catalogInput()
		in.NativeItemID = id
		if _, err := service.InstallCatalog(ctx, p, w, in); err == nil {
			t.Fatal("unsupported accepted")
		}
	}
	catalogCounts(t, db, 0)
	down, err := os.ReadFile("../../../migrations/000065_official_catalog.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err = db.Transaction(func(tx *gorm.DB) error {
		if e := tx.Exec(string(down)).Error; e != nil {
			return e
		}
		return errors.New("rollback empty down probe")
	}); err == nil {
		t.Fatal("probe unexpectedly committed")
	}
	if _, err = service.InstallCatalog(ctx, p, w, catalogInput()); err != nil {
		t.Fatal(err)
	}
	if err = db.Exec(string(down)).Error; err == nil {
		t.Fatal("destructive down accepted")
	}
	catalogCounts(t, db, 1)
}
