-- ============================================================================
-- İTÜ Ayazağa Kampüsü GES, UHI ve Yeşil Çatı (Biosolar) CBS Veri Tabanı
-- Fiziksel Model (PostgreSQL + PostGIS, SRID 5254: ITRF96 / TUREF TM30)
-- UML Sınıfları: KAMPUS, BINA, GES_PANEL, LST_SAHNE, BINA_SICAKLIK, KARAR
-- Standartlar: OGC Simple Features for SQL, ISO 19115, TUCBS Bina Veri Teması
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS postgis_raster;

DROP TABLE IF EXISTS karar CASCADE;
DROP TABLE IF EXISTS bina_sicaklik CASCADE;
DROP TABLE IF EXISTS ges_panel CASCADE;
DROP TABLE IF EXISTS lst_sahne CASCADE;
DROP TABLE IF EXISTS bina CASCADE;
DROP TABLE IF EXISTS kampus CASCADE;

CREATE TABLE kampus (
    kampus_id   SERIAL PRIMARY KEY,
    ad          VARCHAR(120) NOT NULL,
    alan_m2     NUMERIC(12, 1) NOT NULL CHECK (alan_m2 > 0),
    sinir       geometry(MultiPolygon, 5254) NOT NULL
);

CREATE TABLE bina (
    bina_id             INTEGER PRIMARY KEY,
    kampus_id           INTEGER NOT NULL REFERENCES kampus(kampus_id) ON DELETE CASCADE,
    env_id              VARCHAR(32) NOT NULL UNIQUE,
    ad                  VARCHAR(180) NOT NULL,
    cati_tipi           VARCHAR(40) NOT NULL CHECK (cati_tipi IN ('Düz Beton', 'Eğimli / Kırma', 'Özel Formlu / Metal')),
    duz_yuzey_orani     NUMERIC(5, 3),
    cati_alani_m2       NUMERIC(10, 1) NOT NULL CHECK (cati_alani_m2 > 0),
    yukseklik_m         NUMERIC(6, 1),
    yeni_panel_sayisi   INTEGER NOT NULL DEFAULT 0,
    yeni_ges_kwp        NUMERIC(8, 2) NOT NULL DEFAULT 0,
    yillik_uretim_mwh   NUMERIC(9, 2) NOT NULL DEFAULT 0,
    geom                geometry(MultiPolygon, 5254) NOT NULL
);

CREATE TABLE ges_panel (
    panel_id        SERIAL PRIMARY KEY,
    bina_id         INTEGER NOT NULL REFERENCES bina(bina_id) ON DELETE CASCADE,
    dizi_adi        VARCHAR(120) NOT NULL,
    modul_sayisi    INTEGER NOT NULL CHECK (modul_sayisi > 0),
    alan_m2         NUMERIC(8, 1) NOT NULL CHECK (alan_m2 > 0),
    kurulu_kwp      NUMERIC(7, 2) NOT NULL,
    egim_derece     NUMERIC(5, 1),
    baki_derece     NUMERIC(5, 1),
    degerlendirme   TEXT,
    geom            geometry(MultiPolygon, 5254) NOT NULL
);

CREATE TABLE lst_sahne (
    sahne_id                VARCHAR(64) PRIMARY KEY,
    tarih                   DATE NOT NULL,
    sensor                  VARCHAR(20) NOT NULL,
    path_row                VARCHAR(10) NOT NULL,
    bulut_orani             NUMERIC(5, 2) NOT NULL CHECK (bulut_orani >= 0),
    gecerli_piksel_orani    NUMERIC(5, 4) NOT NULL,
    lst_min                 NUMERIC(5, 2),
    lst_ort                 NUMERIC(5, 2),
    lst_maks                NUMERIC(5, 2),
    raster_dosya            VARCHAR(80) NOT NULL
);

CREATE TABLE bina_sicaklik (
    bina_id         INTEGER NOT NULL REFERENCES bina(bina_id) ON DELETE CASCADE,
    sahne_id        VARCHAR(64) NOT NULL REFERENCES lst_sahne(sahne_id) ON DELETE CASCADE,
    lst_min         NUMERIC(5, 2),
    lst_ort         NUMERIC(5, 2) NOT NULL,
    lst_max         NUMERIC(5, 2) NOT NULL,
    piksel_sayisi   INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (bina_id, sahne_id)
);

CREATE TABLE karar (
    bina_id                 INTEGER PRIMARY KEY REFERENCES bina(bina_id) ON DELETE CASCADE,
    lst_ort_c               NUMERIC(5, 2) NOT NULL,
    uhi_anomali_orman_c     NUMERIC(5, 2),
    verim_kaybi_yuzde       NUMERIC(5, 2) NOT NULL CHECK (verim_kaybi_yuzde >= 0),
    ek_mwh_dt5              NUMERIC(7, 2),
    ek_mwh_dt8              NUMERIC(7, 2),
    ek_mwh_dt10             NUMERIC(7, 2),
    karar_kodu              SMALLINT NOT NULL CHECK (karar_kodu IN (1, 2, 3)),
    karar_sinifi            VARCHAR(64) NOT NULL,
    karar_alt_grup          VARCHAR(48) NOT NULL,
    oneri                   TEXT NOT NULL
);

-- GiST (R-tree) Mekânsal İndeksler
CREATE INDEX idx_kampus_sinir_gist ON kampus USING GIST (sinir);
CREATE INDEX idx_bina_geom_gist    ON bina USING GIST (geom);
CREATE INDEX idx_ges_geom_gist     ON ges_panel USING GIST (geom);
