/* Formatos en español de Argentina, en la zona horaria de RM. */
const TZ = "America/Argentina/Buenos_Aires";

export function fecha(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("es-AR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" }).format(
    new Date(iso),
  );
}

export function fechaHora(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    /* 24 h: "20:18" y no "08:18 p. m.", que se corta en columnas angostas. */
    hourCycle: "h23",
  })
    .format(new Date(iso))
    .replace(",", "");
}
