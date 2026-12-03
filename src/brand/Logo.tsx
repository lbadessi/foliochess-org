// FolioChess logo: a knight on a page with a folded corner (public/logo.svg).
export function Logo({ size = 30 }: { size?: number }) {
  return <img className="brand-logo" src={`${import.meta.env.BASE_URL}logo.svg`} width={size} height={size} alt="" aria-hidden />
}
