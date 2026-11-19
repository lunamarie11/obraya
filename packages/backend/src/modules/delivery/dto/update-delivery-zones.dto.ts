import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

// Ver ADR-028: códigos postales donde trabaja el delivery independiente.
export class UpdateDeliveryZipCodesDto {
  @ApiProperty({ type: [String], example: ['1173', '1181'] })
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @MaxLength(10, { each: true })
  zipCodes: string[];
}
