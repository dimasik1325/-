export const responses = [];
export const shown = [];
export const pages = [];
export class ActionFormData {
  title(value) { this.name = value; return this; }
  body(value) { this.content = value; return this; }
  button() { return this; }
  async show() { shown.push(this.name); pages.push({title:this.name,body:this.content}); return responses.shift() ?? { canceled: true }; }
}
export class MessageFormData extends ActionFormData {
  button1() { return this; }
  button2() { return this; }
}
export const FormCancelationReason = { UserBusy: 'UserBusy', UserClosed: 'UserClosed' };
