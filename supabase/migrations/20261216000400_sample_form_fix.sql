-- =====================================================================
-- Test verisi düzeltmesi: örnek programdaki form kartları "Duygu günlüğü"
-- örnek formuna bağlanır; form yoksa eklenir. Yalnız örnek veri
-- (kimliği 5eed… ile başlayan satırlar) etkilenir; gerçek ortamda bu
-- satırlar olmadığı için hiçbir şey yapmaz. Sonunda doğrulanır: bağlanmamış
-- örnek form kartı kalırsa yükleme hata verir.
-- =====================================================================
do $$
declare
  v_ws  uuid := '5eed000e-0000-4000-8000-000000000001';
  v_ins uuid;
  v_ver uuid;
begin
  if not exists (select 1 from public.workspaces where id = v_ws) then return; end if;

  select i.id into v_ins from public.instruments i where i.workspace_id = v_ws and i.code = 'duygu_gunlugu';
  if v_ins is null then
    insert into public.instruments
      (id, workspace_id, code, name, visibility, license_note, purpose, exercise_settings)
    values ('5eed000f-0000-4000-8000-000000000003', v_ws, 'duygu_gunlugu',
            'Duygu günlüğü (örnek egzersiz)', 'library',
            'Imustro tarafından yazılmış örnek egzersiz; test amaçlı.', 'exercise',
            '{"reminder":{"mode":"daily","time":"20:00","clientCanChange":true},"shareWithExpert":true}')
    returning id into v_ins;
  end if;

  select v.id into v_ver from public.instrument_versions v
  where v.instrument_id = v_ins and v.status = 'published' order by v.version desc limit 1;
  if v_ver is null then
    insert into public.instrument_versions (instrument_id, version, definition)
    values (v_ins, coalesce((select max(version) from public.instrument_versions where instrument_id = v_ins), 0) + 1,
      '{"instructions":"Gün içinde fark ettiğin bir duyguyu ve onu neyin tetiklediğini yaz.",
        "items":[
          {"id":"durum","text":"Ne oldu?","type":"text","multiline":true},
          {"id":"duygu","text":"Ne hissettin?","type":"text"},
          {"id":"yogunluk","text":"Duygunun yoğunluğu","type":"number","min":0,"max":10,"display":"slider"},
          {"id":"nefes","text":"Nefes egzersizini yaptım","type":"single_choice","display":"checkbox","required":false,
           "options":[{"value":0,"label":"Hayır"},{"value":1,"label":"Evet"}]}]}')
    returning id into v_ver;
    update public.instrument_versions set status = 'published', published_at = now() where id = v_ver;
  end if;

  alter table public.blocks disable trigger user;
  update public.blocks
  set props = (props - 'exerciseCode') || jsonb_build_object('instrumentVersionId', v_ver)
  where id::text like '5eed%' and type = 'exercise' and not props ? 'instrumentVersionId';
  alter table public.blocks enable trigger user;

  if exists (select 1 from public.blocks
             where id::text like '5eed%' and type = 'exercise' and not props ? 'instrumentVersionId') then
    raise exception 'Örnek form kartları bağlanamadı';
  end if;
  raise notice 'Örnek form kartları bağlı: %', (select count(*) from public.blocks
    where id::text like '5eed%' and type = 'exercise' and props ->> 'instrumentVersionId' = v_ver::text);
end $$;
