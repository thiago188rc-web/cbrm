# Configuración de Auth del proyecto remoto (rm-growth-os)

`config push` sube **todo lo que el archivo declara**. El `../config.jsonc` es
el de desarrollo local y trae valores por defecto (MFA, pooler, storage) que
no deben pisar producción. Por eso la configuración de Auth de producción
vive acá, mínima, y se sube así (desde la raíz del repo):

```bash
npx supabase@3.5.0 config diff --workdir supabase/remoto --remote=dcodiiwrmdehkwgwepfo --agent no
npx supabase@3.5.0 config push --workdir supabase/remoto --remote=dcodiiwrmdehkwgwepfo --agent no --yes
```

Lo que fija: sin registro abierto (solo invitaciones), contraseña mínima de
10 caracteres, links de invitación/recuperación de 24 h y las URLs del panel.
