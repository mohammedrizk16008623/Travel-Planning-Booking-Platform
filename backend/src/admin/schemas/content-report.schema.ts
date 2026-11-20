import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type ContentReportDocument = HydratedDocument<ContentReport>;

export enum ReportStatus {
  OPEN = 'open',
  DISMISSED = 'dismissed',
  HIDDEN = 'hidden',
  DELETED = 'deleted',
}

export enum ContentType {
  POST = 'post',
  COMMENT = 'comment',
  REVIEW = 'review',
  ITINERARY = 'itinerary',
}

@Schema({ timestamps: true })
export class ContentReport {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  reporterId!: Types.ObjectId;

  @Prop({ required: true, enum: ContentType })
  contentType!: ContentType;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  contentId!: Types.ObjectId;

  @Prop({ required: true, trim: true, maxlength: 1000 })
  reason!: string;

  @Prop({
    required: true,
    enum: ReportStatus,
    default: ReportStatus.OPEN,
  })
  status!: ReportStatus;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  resolvedBy!: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  resolvedAt!: Date | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const ContentReportSchema = SchemaFactory.createForClass(ContentReport);

ContentReportSchema.index(
  { reporterId: 1, contentType: 1, contentId: 1 },
  { unique: true },
);

ContentReportSchema.index({ status: 1, createdAt: -1 });
