declare module 'virtual:precisign-sample-emails' {
  const previews: ReadonlyArray<ReadonlyArray<{
    role: string;
    to: string;
    name: string;
    subject: string;
    html: string;
  }>>;
  export default previews;
}
