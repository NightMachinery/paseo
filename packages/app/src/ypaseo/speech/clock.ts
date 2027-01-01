// YPaseo fork: see YPASEO.md. How long a recording is: 0:07.
export const clock = (seconds: number) =>
  `${Math.floor(Math.round(seconds) / 60)}:${String(Math.round(seconds) % 60).padStart(2, "0")}`;
