package handler

import (
	"devtool/internal/domain"
	"net/http"
	"strconv"
)

func (h *LibraryHandler) catalogList(catalog domain.CatalogUsecase) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		p, workspace, err := h.identity(r)
		if err != nil {
			writeLibraryError(w, r, err)
			return
		}
		offset, limit := 0, 50
		if raw := r.URL.Query().Get("offset"); raw != "" {
			offset, err = strconv.Atoi(raw)
			if err != nil {
				writeLibraryError(w, r, domain.ErrInvalidLibrary)
				return
			}
		}
		if raw := r.URL.Query().Get("limit"); raw != "" {
			limit, err = strconv.Atoi(raw)
			if err != nil {
				writeLibraryError(w, r, domain.ErrInvalidLibrary)
				return
			}
		}
		page, err := catalog.CatalogItems(r.Context(), p, workspace, offset, limit)
		if err != nil {
			writeLibraryError(w, r, err)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSONResponse(w, http.StatusOK, page)
	}
}
func (h *LibraryHandler) catalogInstall(catalog domain.CatalogUsecase) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		p, workspace, err := h.identity(r)
		if err != nil {
			writeLibraryError(w, r, err)
			return
		}
		var in domain.CatalogInstallInput
		r.Body = http.MaxBytesReader(w, r.Body, 4096)
		if err = decodeLibraryRequest(w, r, &in); err != nil {
			writeLibraryError(w, r, err)
			return
		}
		result, err := catalog.InstallCatalog(r.Context(), p, workspace, in)
		if err != nil {
			writeLibraryError(w, r, err)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSONResponse(w, http.StatusCreated, result)
	}
}
