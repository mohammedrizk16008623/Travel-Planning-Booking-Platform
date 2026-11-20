import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type UserDocument = HydratedDocument<User>;

export enum UserRole {
  USER = 'user',
  ADMIN = 'admin',
  HOTEL_MODERATOR = 'hotel_moderator',
  AIRLINE_MODERATOR = 'airline_moderator',
}

export enum UserStatus {
  ACTIVE = 'active',
  SUSPENDED = 'suspended',
  DEACTIVATED = 'deactivated',
}

@Schema({ timestamps: true })
export class User {
  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
  })
  email!: string;

  @Prop({ default: false })
  emailVerificationPending!: boolean;

  @Prop({ type: Date })
  emailVerifiedAt?: Date;

  @Prop({ type: String, select: false })
  emailVerificationTokenHash?: string;

  @Prop({ type: Date, select: false })
  emailVerificationIssuedAt?: Date;

  @Prop({ type: Date, select: false })
  emailVerificationExpiresAt?: Date;

  // ACC-07: an emailed password reset code, stored only as a SHA-256 hash.
  @Prop({ type: String, select: false })
  passwordResetTokenHash?: string;

  @Prop({ type: Date, select: false })
  passwordResetIssuedAt?: Date;

  @Prop({ type: Date, select: false })
  passwordResetExpiresAt?: Date;

  // Store a hashed password, never the original password.
  @Prop({ required: true, select: false })
  passwordHash!: string;

  @Prop({
    required: true,
    enum: UserRole,
    default: UserRole.USER,
  })
  role!: UserRole;

  @Prop({
    required: true,
    enum: UserStatus,
    default: UserStatus.ACTIVE,
  })
  status!: UserStatus;

  @Prop({ required: true })
  termsAccepted!: boolean;

  @Prop({ required: true })
  privacyAccepted!: boolean;

  @Prop({ default: 0 })
  failedLoginAttempts!: number;

  @Prop({ type: Date, default: null })
  lockUntil!: Date | null;

  @Prop({ default: false })
  mustChangePassword!: boolean;

  @Prop({ type: String, default: null, select: false })
  refreshTokenHash!: string | null;

  @Prop({ type: Date, default: null })
  lastSessionActivity!: Date | null;

  @Prop({ type: String, default: null, select: false })
  activeSessionId!: string | null;

  @Prop({ type: String, default: null })
  phone!: string | null;

  @Prop({ default: 'EGP' })
  preferredCurrency!: string;

  // Automatically managed by Mongoose timestamps.
  createdAt!: Date;
  updatedAt!: Date;
}

export const UserSchema = SchemaFactory.createForClass(User);

UserSchema.index({ emailVerificationTokenHash: 1 }, { sparse: true });
UserSchema.index({ passwordResetTokenHash: 1 }, { sparse: true });
