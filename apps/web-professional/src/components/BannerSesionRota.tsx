/**
 * Aviso de sesión rota — R57.
 *
 * ── El problema ──────────────────────────────────────────────────────
 *
 * El 5 de noviembre de 2026 el token de Keycloak era válido y `/api/me`
 * respondía 404 «sin profesional para este token» (ver `routes/me.ts`).
 * El profesional siguió llenando una consulta durante cinco minutos: cada
 * guardado se rechazaba y la pantalla no decía nada, porque el fallo de
 * `/api/me` solo dejaba el nombre de la clínica sin pintar. Los datos de
 * esa consulta se perdieron.
 *
 * ── Por qué un banner y no un toast ──────────────────────────────────
 *
 * Un toast se va a los pocos segundos y quien está midiendo a un paciente
 * no mira la pantalla en ese momento. Esto se queda hasta que se recargue:
 * no se puede cerrar, porque cerrarlo devolvería al mismo silencio que
 * costó una consulta.
 *
 * No propone «Cerrar sesión»: lo que hay escrito en pantalla sobrevive a
 * una recarga —el borrador local lo guarda, ver `BorradorValoracion`— y no
 * a un login nuevo. Primero copiar, después recargar.
 */
export function BannerSesionRota() {
  return (
    <div
      role="alert"
      aria-live="assertive"
      /*
       * z-[100]: por encima de TODO lo que ya se superpone —menú (z-40),
       * modales (z-50) y el modal de cambios sin guardar (z-[60])—. Un
       * aviso que un diálogo puede tapar no es un aviso.
       */
      className="fixed inset-x-0 top-0 z-[100] flex flex-wrap items-center justify-center gap-x-4 gap-y-2 px-4 py-2.5 text-sm shadow-md"
      /*
       * Amarillo de advertencia con texto oscuro, a mano y no por token de
       * marca: este aviso tiene que leerse igual en las ocho paletas
       * white-label, y `--status-alert` cambia de tono con cada una.
       */
      style={{ backgroundColor: '#fde047', color: '#1c1917' }}
    >
      <p className="font-medium">
        Tu sesión tiene un problema. Guardá una copia de tu trabajo y recargá la página.
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="shrink-0 rounded-md px-3 py-1 text-sm font-semibold"
        style={{ backgroundColor: '#1c1917', color: '#fde047' }}
      >
        Recargar ahora
      </button>
    </div>
  )
}
