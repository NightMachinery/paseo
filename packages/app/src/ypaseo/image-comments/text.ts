// YPaseo fork: see YPASEO.md (comments on images).
export const COMMENT_TEXT = {
  comment: "Comment on this image",
  hint: "Tap a spot to comment on it",
  whole: "Whole image",
  mark: (number: number) => `Mark ${number}`,
  placeholder: (number: number | null) =>
    number === null ? "Comment on the whole image" : `Comment on mark ${number}`,
  remove: "Remove this comment",
  done: "Done",
  goes: (count: number) =>
    count === 1
      ? "1 comment goes with your next message"
      : `${count} comments go with your next message`,
  sent: "Sent with this image",
  dictate: "Dictate the comment",
  stop: "Stop and write it down",
  cancel: "Cancel the recording",
  writing: "Writing it down…",
  nothingHeard: "Nothing was heard.",
  dictationFailed: "This could not be written down. It is kept in Recent dictations.",
  retry: "Try again",
  notConnected: "The host is not connected.",
  notStored: "This image can't be added to a message from here.",
  count: (count: number) => (count === 1 ? "1 comment" : `${count} comments`),
};
