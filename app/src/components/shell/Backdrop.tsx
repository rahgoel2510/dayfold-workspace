/**
 * Soft colour field behind the app. The glass sidebar blurs it, which is what makes the
 * frosted effect visible.
 *
 * It is deliberately static, made of plain radial gradients. An earlier version drifted
 * four 500px blobs with `filter: blur(120px)` forever, which kept the GPU busy and burned
 * about one CPU core while the app sat idle (NFR-3 allows 0.5%).
 */
const FIELD = [
  "radial-gradient(560px circle at 0% 0%, rgba(79,140,255,0.30), transparent 70%)",
  "radial-gradient(520px circle at 18% 100%, rgba(74,143,154,0.25), transparent 70%)",
  "radial-gradient(420px circle at 100% 40%, rgba(233,196,106,0.25), transparent 70%)",
  "radial-gradient(360px circle at 66% 100%, rgba(238,110,94,0.15), transparent 70%)",
].join(", ");

export default function Backdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10"
      style={{ backgroundImage: FIELD }}
    />
  );
}
