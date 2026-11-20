import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type AuditLogDocument = HydratedDocument<AuditLog>;

@Schema({ timestamps: true, collection: 'audit_logs' })
export class AuditLog {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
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
