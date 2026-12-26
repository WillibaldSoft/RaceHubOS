import { useState, useRef } from "react";
import { getImgUrl } from "@/utils/image";
import { Car, Images } from "lucide-react";
function CarPhoto({ car, preview = false }) {
  const [failed, setFailed] = useState(false);
  const size = preview ? "h-28 w-40 max-w-[48%]" : "h-20 w-full";
  return car.img && !failed ? (
    <img
      src={getImgUrl(car.img)}
      alt={car.brand + " " + car.model}
      className={size + " rounded-lg object-contain"}
      loading={preview ? "eager" : "lazy"}
      decoding="async"
      onError={() => setFailed(true)}
    />
  ) : (
    <span
      className={
        size +
        " flex flex-col items-center justify-center rounded-lg bg-muted text-xs text-muted-foreground"
      }
    >
      <Car size={32} color={car.color} aria-hidden="true" />
      Kein Bild
    </span>
  );
}

export function CarGallery({ cars, value, choose }) {
  const [open, toggle] = useState(false);
  const selected = cars.find((c) => c.id === value);
  if (!cars.length) return null;
  return (
    <>
      {selected && (
        <div
          className="flex items-center gap-3 rounded-lg bg-muted/40 p-2"
          data-testid="assigned-car"
        >
          <CarPhoto key={selected.id} car={selected} preview />
          <div className="min-w-0 break-words">
            <strong>
              {selected.brand} {selected.model}
            </strong>
            <p className="text-muted-foreground">
              {[selected.year, selected.scale].filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>
      )}
      <button
        type="button"
        aria-expanded={open}
        className="rounded-lg border px-3 py-2 hover:bg-accent"
        onClick={() => toggle(!open)}
      >
        {open ? "Bilder ausblenden" : "Auto nach Bild auswählen"}
      </button>
      {open && (
        <Choices
          cars={cars}
          value={value}
          choose={(id) => {
            choose(id);
            toggle(false);
          }}
        />
      )}
    </>
  );
}

function Choices({ cars, value, choose, describe }) {
  return (
    <div className="grid max-h-80 grid-cols-2 gap-2 overflow-y-auto p-1 sm:grid-cols-3">
      {cars.map((c) => (
        <button
          type="button"
          key={c.id}
          aria-pressed={value === c.id}
          className="min-w-0 rounded-lg border p-2 text-left hover:bg-accent aria-pressed:ring-2 aria-pressed:ring-primary"
          onClick={() => {
            choose(c.id);
          }}
        >
          <CarPhoto car={c} />
          <span className="block break-words font-medium">
            {c.brand} {c.model}
          </span>
          <span className="text-xs text-muted-foreground">
            {[c.year, c.scale].filter(Boolean).join(" · ")}
          </span>
          {describe?.(c) && (
            <span className="block text-xs">{describe(c)}</span>
          )}
        </button>
      ))}
    </div>
  );
}
export function GalleryButton({ cars, value, choose, label, describe }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const title = "Auto nach Bild auswählen · " + label;
  return (
    <>
      <button
        type="button"
        className="shrink-0 rounded-lg border p-2 hover:bg-accent"
        disabled={!cars.length}
        title={title}
        aria-label={title}
        onClick={() => {
          setOpen(true);
          ref.current.showModal();
        }}
      >
        <Images size={18} />
      </button>
      <dialog
        ref={ref}
        aria-label={title}
        onClose={() => setOpen(false)}
        className="m-auto w-[min(94vw,42rem)] max-h-[92dvh] rounded-xl border bg-card p-4 text-foreground shadow-xl backdrop:bg-black/60"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <strong>{title}</strong>
          <button
            className="rounded border p-2"
            type="button"
            onClick={() => ref.current.close()}
          >
            Schließen
          </button>
        </div>
        {open && (
          <Choices
            cars={cars}
            value={value}
            describe={describe}
            choose={(id) => {
              ref.current.close();
              choose(id);
            }}
          />
        )}
      </dialog>
    </>
  );
}
