import {
  createHash,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";

/** 256 random bits, safe to put in an address or a header. */
export const newSecret = () => randomBytes(32).toString("base64url");

const LETTERS = "23456789abcdefghjkmnpqrstuvwxyz";

/** Short enough to type on a phone. Only for something that expires soon. */
export const newCode = () =>
  Array.from({ length: 10 }, () => LETTERS[randomInt(LETTERS.length)]).join("");

/** Secrets are random and long, so a plain hash is enough to protect them. */
export const hashSecret = (secret: string) =>
  createHash("sha256").update(secret).digest("hex");

export const sameSecret = (a: string, b: string) =>
  timingSafeEqual(
    createHash("sha256").update(a).digest(),
    createHash("sha256").update(b).digest(),
  );
