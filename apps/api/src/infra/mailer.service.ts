import { Injectable, Logger } from '@nestjs/common';
import nodemailer, { Transporter } from 'nodemailer';
import { config } from '../config';

@Injectable()
export class MailerService {
  private readonly log = new Logger('E-mail');
  private transport?: Transporter;

  get enabled() {
    return !!config().SMTP_HOST;
  }

  async send(to: string, subject: string, text: string) {
    const c = config();
    if (!c.SMTP_HOST) {
      this.log.warn(`SMTP não configurado; e-mail "${subject}" não enviado.`);
      return false;
    }
    this.transport ??= nodemailer.createTransport({
      host: c.SMTP_HOST,
      port: c.SMTP_PORT,
      secure: c.SMTP_PORT === 465,
      auth: c.SMTP_USER ? { user: c.SMTP_USER, pass: c.SMTP_PASSWORD } : undefined,
    });
    await this.transport.sendMail({ from: c.MAIL_FROM, to, subject, text });
    return true;
  }
}
