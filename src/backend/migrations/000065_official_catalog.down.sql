LOCK TABLE library_catalog_provenance, library_catalog_receipts, library_catalog_audit IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM library_catalog_provenance)
 OR EXISTS (SELECT 1 FROM library_catalog_receipts)
 OR EXISTS (SELECT 1 FROM library_catalog_audit) THEN
  RAISE EXCEPTION 'cannot remove official catalog schema while provenance, receipts or audit remain';
 END IF;
END $$;
DROP TABLE library_catalog_audit;
DROP TABLE library_catalog_receipts;
DROP TABLE library_catalog_provenance;
