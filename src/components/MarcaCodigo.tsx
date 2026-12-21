// Marca do Diego Rezende Digital: pequeno código de barras.

export default function MarcaCodigo({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={"inline-block h-5 w-[26px] " + className}
      style={{
        backgroundImage:
          "repeating-linear-gradient(90deg, currentColor 0 3px, transparent 3px 5px, currentColor 5px 6px, transparent 6px 9px)",
      }}
    />
  );
}
