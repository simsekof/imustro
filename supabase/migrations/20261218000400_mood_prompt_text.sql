-- Duygu Kartları açıklama metni değişti (kullanıcı kararı, 2026-12-18).
-- Eski varsayılan metin bir genel/klinik kaydı olarak durduysa, şu andan geçerli
-- yeni metinle yenilenir (eski satır kapanır, geçmiş kalır). Kliniğin kendi
-- yazdığı farklı metne dokunulmaz.
do $$
declare
  v_old jsonb := to_jsonb('Lütfen neler yaşadığınızı ayrıntılı şekilde anlatarak sürecinize katkı sağlayabilir, dilerseniz bu notlarınızı uzmanınızla paylaşabilirsiniz.'::text);
  v_new jsonb := to_jsonb('Lütfen neler olup bittiğini, içinizde neler olduğunu buraya istediğiniz kadar yazın. Bunlara uzmanla görüşmenizden önce göz atmanız, seansınızı daha nitelikli hale getirebilir.'::text);
  v_now timestamptz := clock_timestamp();
  r record;
begin
  for r in
    select id, scope, workspace_id from public.settings
    where key = 'client_app.mood_prompt' and value = v_old and valid_to is null and valid_from < v_now
  loop
    update public.settings set valid_to = v_now where id = r.id;
    insert into public.settings (key, scope, workspace_id, value, valid_from)
    values ('client_app.mood_prompt', r.scope, r.workspace_id, v_new, v_now);
  end loop;
end $$;
