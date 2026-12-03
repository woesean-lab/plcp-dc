import { useEffect, useId, useRef, useState } from "react";
import { ImagePlus, LoaderCircle, Trash2 } from "lucide-react";
import { Button } from "./ui/button";
import { AVATAR_MAX_BYTES, AVATAR_MAX_EDGE, AVATAR_MAX_FRAME_PIXELS } from "../../shared/humanizer-avatar.mjs";

export function HumanizerAvatarUpload({ value, disabled, inputLabel, onChange, onReading }: {
  value?: string; disabled: boolean; inputLabel: string; onChange: (value: string) => void; onReading: (reading: boolean) => void;
}) {
  const id = useId();
  const [dragging, setDragging] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [filename, setFilename] = useState("");
  const inFlight = useRef(false);
  const generation = useRef(0);
  const reader = useRef<FileReader | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => () => { generation.current++; reader.current?.abort(); }, []);
  const blocked = disabled || reading;

  async function chooseFiles(files: FileList | File[] | null) {
    if (disabled || inFlight.current || !files?.length) return;
    setError("");
    if (files.length !== 1) { setError("Choose one avatar image at a time."); return; }
    const file = files[0];
    if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type) || !file.size || file.size > AVATAR_MAX_BYTES) {
      setError("Choose a PNG, JPG, WEBP or GIF image up to 1 MB."); return;
    }
    const request = ++generation.current;
    inFlight.current = true; setReading(true); onReading(true);
    try {
      const bitmap = await createImageBitmap(file);
      try {
        if (!bitmap.width || !bitmap.height || bitmap.width > AVATAR_MAX_EDGE || bitmap.height > AVATAR_MAX_EDGE || bitmap.width * bitmap.height > AVATAR_MAX_FRAME_PIXELS) {
          throw Error("Choose an image no larger than 4096 × 4096 pixels.");
        }
      } finally { bitmap.close(); }
      if (request !== generation.current) return;
      const data = await new Promise<string>((resolve, reject) => {
        const next = new FileReader(); reader.current = next;
        next.onload = () => resolve(String(next.result));
        next.onerror = next.onabort = () => reject(Error("This image could not be read. Choose another file."));
        next.readAsDataURL(file);
      });
      if (request === generation.current) { onChange(data); setFilename(file.name); }
    } catch (cause) {
      if (request === generation.current) setError(cause instanceof Error && cause.message.includes("4096") ? cause.message : "This image could not be read. Choose a valid PNG, JPG, WEBP or GIF.");
    } finally {
      if (request === generation.current) { inFlight.current = false; setReading(false); onReading(false); }
    }
  }

  return <div className="settings-field monitor-humanizer-upload monitor-humanizer-bio"
    onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = blocked ? "none" : "copy"; }}
    onDragEnter={event => { event.preventDefault(); if (!blocked && event.dataTransfer.types.includes("Files")) setDragging(true); }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
    onDrop={event => { event.preventDefault(); setDragging(false); if (!blocked) void chooseFiles(event.dataTransfer.files); }}>
    <span className="field-label">Profile avatar</span>
    <div className={`monitor-avatar-upload-surface${value ? " has-avatar" : ""}`}>
    <label className={`community-stock-import-dropzone monitor-avatar-dropzone${dragging && !blocked ? " is-dragging" : ""}${blocked ? " is-disabled" : ""}`} aria-busy={reading}>
      <input ref={input} type="file" className="sr-only" accept="image/png,image/jpeg,image/webp,image/gif" aria-label={inputLabel} aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`} aria-invalid={Boolean(error)} disabled={blocked}
        onChange={event => { void chooseFiles(event.target.files); event.target.value = ""; }} />
      {reading ? <LoaderCircle className="h-6 w-6 animate-spin" aria-hidden="true" /> : value ? <span className="settings-bot-avatar"><img src={value} alt="Selected avatar" /></span> : <ImagePlus className="h-6 w-6" aria-hidden="true" />}
      <span><strong>{reading ? "Checking image…" : dragging ? "Drop your avatar here" : value ? filename || "Avatar selected" : "Drag an image here, or click to browse"}</strong>
        <small id={`${id}-help`}>{value ? "Drop another image or click to change · " : ""}PNG, JPG, WEBP or GIF · Up to 1 MB · 4096 × 4096 max</small></span>
    </label>
    {value ? <div className="community-member-row-actions monitor-avatar-remove-action"><Button type="button" variant="dangerGhost" size="icon-sm" aria-label="Remove avatar" title="Remove avatar" disabled={blocked} onClick={() => { onChange(""); setFilename(""); setError(""); input.current?.focus(); }}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button></div> : null}
    </div>
    {error ? <p id={`${id}-error`} className="monitor-humanizer-error" role="alert">{error}</p> : null}
  </div>;
}
