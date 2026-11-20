import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type AuditLogDocument = HydratedDocument<AuditLog>;

@Schema({ timestamps: true, collection: 'audit_logs' })
export class AuditLog {
  // SchemaTypes.ObjectId, not Types.ObjectId: @nestjs/mongoose 12 turns
  // `type: Types.ObjectId` into an untyped (Mixed) field, which stored the
  // admin id as a string so a lookup by ObjectId never matched.
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  adminId!: Types.ObjectId;

  @Prop({ required: true, trim: true })
  action!: string;

  @Prop({ trim: true })
  targetType?: string;

  @Prop({ trim: true })
  targetId?: string;

  @Prop({ type: Object, default: {} })
  details!: Record<string, unknown>;

  @Prop()
  createdAt!: Date;

  @Prop()
  updatedAt!: Date;
}

export const AuditLogSchema = SchemaFactory.createForClass(AuditLog);

AuditLogSchema.index({ createdAt: -1 });
AuditLogSchema.index({ adminId: 1, createdAt: -1 });
