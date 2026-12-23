-- ============================================================================
-- İTÜ Ayazağa CBS Projesi — Mekânsal ve İlişkisel Analiz Sorguları (PostGIS)
-- ============================================================================

-- SORGU 1 (Sunum Slayt 11 Doğrulaması): En sıcak çatılar, göreli verim kaybı (%) ve GES potansiyeli
SELECT
    b.bina_id,
    b.ad,
    b.cati_tipi,
    ROUND(ST_Area(b.geom)::numeric, 1) AS postgis_alan_m2,
    ROUND(AVG(s.lst_ort), 2) AS cok_yilli_lst_ort_c,
    ROUND(GREATEST(0, AVG(s.lst_ort) - 25.0) * 0.4, 2) AS verim_kaybi_yuzde,
    b.yeni_ges_kwp,
    b.yillik_uretim_mwh,
    k.karar_sinifi
FROM bina b
JOIN bina_sicaklik s USING (bina_id)
JOIN karar k USING (bina_id)
WHERE ST_Area(b.geom) >= 900
GROUP BY b.bina_id, b.ad, b.cati_tipi, b.geom, b.yeni_ges_kwp, b.yillik_uretim_mwh, k.karar_sinifi
ORDER BY cok_yilli_lst_ort_c DESC
LIMIT 20;

-- SORGU 2 (Mekânsal Topoloji Sorgusu — ST_Intersects & ST_Area): Mevcut GES panellerinin bina çatı kaplama oranı
SELECT
    b.ad AS bina_adi,
    COUNT(p.panel_id) AS dizi_sayisi,
    SUM(p.modul_sayisi) AS toplam_modul,
    ROUND(SUM(ST_Area(p.geom))::numeric, 1) AS mevcut_panel_alani_m2,
    ROUND((SUM(ST_Area(p.geom)) / ST_Area(b.geom) * 100)::numeric, 2) AS cati_kaplama_yuzde,
    k.lst_ort_c,
    k.oneri
FROM bina b
JOIN ges_panel p ON ST_Intersects(b.geom, p.geom)
JOIN karar k USING (bina_id)
GROUP BY b.bina_id, b.ad, b.geom, k.lst_ort_c, k.oneri;

-- SORGU 3 (3 Sınıflı Karar Özeti ve Yeşil Çatı Delta_T = 5, 8, 10 °C Duyarlılık Tablosu)
SELECT
    k.karar_kodu,
    k.karar_sinifi,
    COUNT(*) AS bina_sayisi,
    ROUND(SUM(b.cati_alani_m2), 0) AS toplam_cati_m2,
    ROUND(AVG(k.lst_ort_c), 2) AS sinif_ort_lst_c,
    ROUND(AVG(k.verim_kaybi_yuzde), 2) AS ort_verim_kaybi_yuzde,
    ROUND(SUM(b.yeni_ges_kwp), 1) AS toplam_potansiyel_kwp,
    ROUND(SUM(b.yillik_uretim_mwh), 1) AS baz_yillik_mwh,
    ROUND(SUM(k.ek_mwh_dt5), 2) AS ek_kazanc_dt5_mwh,
    ROUND(SUM(k.ek_mwh_dt8), 2) AS ek_kazanc_dt8_mwh,
    ROUND(SUM(k.ek_mwh_dt10), 2) AS ek_kazanc_dt10_mwh
FROM bina b
JOIN karar k USING (bina_id)
GROUP BY k.karar_kodu, k.karar_sinifi
ORDER BY k.karar_kodu;
