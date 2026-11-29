const VIDEO_URL = "https://drive.google.com/file/d/1z_O1FdOja9bkm84GTvnynA__Lc-ppXZH/view?usp=drivesdk";

/** Aviso de la demo publicada: las dos cuentas son simuladas; el pago real está en el video. */
export function DemoBanner() {
  if (import.meta.env.VITE_NIDO_PUBLIC_DEMO !== "true") return null;
  return (
    <div className="demo-banner" role="note">
      <span>
        <strong>Demo con cuentas simuladas.</strong> Ningún pago mueve dinero real. La transacción real con el MCP de belo está en el video.
      </span>
      <a href={VIDEO_URL} target="_blank" rel="noreferrer">
        Ver el video
      </a>
    </div>
  );
}
