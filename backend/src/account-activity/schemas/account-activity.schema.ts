import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';

export enum AccountActivityAction {
  ACCOUNT_REGISTERED = 'ACCOUNT_REGISTERED',
  EMAIL_VERIFIED = 'EMAIL_VERIFIED',
  LOGIN_SUCCEEDED = 'LOGIN_SUCCEEDED',
  LOGIN_FAILED = 'LOGIN_FAILED',
  ACCOUNT_LOCKED = 'ACCOUNT_LOCKED',
  LOGOUT = 'LOGOUT',
  PASSWORD_CHANGED = 'PASSWORD_CHANGED',
  PROFILE_UPDATED = 'PROFILE_UPDATED',
  ACCOUNT_DEACTIVATED = 'ACCOUNT_DEACTIVATED',
  PASSWORD_RESET = 'PASSWORD_RESET',
  ACCOUNT_SUSPENDED = 'ACCOUNT_SUSPENDED',
  ACCOUNT_REACTIVATED = 'ACCOUNT_REACTIVATED',
  MODERATOR_CREATED = 'MODERATOR_CREATED',
}

@Schema({
  collection: 'account_activity',
  timestamps: { createdAt: true, updatedAt: false },
})
export class AccountActivity {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;

  @Prop({ type: String, enum: AccountActivityAction, required: true })
  action!: AccountActivityAction;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' })
  actorId?: Types.ObjectId;

  createdAt!: Date;
}

export const AccountActivitySchema =
  SchemaFactory.createForClass(AccountActivity);

AccountActivitySchema.index({ userId: 1, createdAt: -1, _id: -1 });
