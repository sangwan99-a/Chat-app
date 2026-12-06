import { IsIn } from 'class-validator';

export class MessageReceiptDto {
  @IsIn(['delivered', 'read'])
  status!: 'delivered' | 'read';
}
