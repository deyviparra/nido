import { ArrowUpRight, FlaskConical } from "lucide-react";

const PITCH = "https://drive.google.com/file/d/1z_O1FdOja9bkm84GTvnynA__Lc-ppXZH/view?usp=drivesdk";

export function DemoBanner() {
  return (
    <aside className="demo-banner" aria-label="Acerca de esta demo">
      <div className="demo-banner-inner">
        <span><FlaskConical size={14} aria-hidden="true" /><span><em className="banner-prefix">Demo con </em>cuentas simuladas</span></span>
        <a href={PITCH} target="_blank" rel="noreferrer">Ver pago real en video <ArrowUpRight size={13} aria-hidden="true" /></a>
      </div>
    </aside>
  );
}
