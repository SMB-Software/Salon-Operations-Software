import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import {
  CreateRoleDto,
  PermissionResponseDto,
  RoleResponseDto,
  UpdateRoleDto,
} from './dto/role.dto.js';
import { RolesService } from './roles.service.js';
import { TENANT_PERMISSIONS } from './tenant-permissions.js';

@ApiTags('Roles & permissions')
@ApiBearerAuth('access-token')
@Controller()
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get('permissions')
  @RequirePermissions('roles.view')
  @ApiOperation({ summary: 'Permissions that roles can be built from (tenant scope)' })
  permissions(): PermissionResponseDto[] {
    return TENANT_PERMISSIONS;
  }

  @Get('roles')
  @RequirePermissions('roles.view')
  @ApiOperation({ summary: 'Roles of the active business with their permissions' })
  list(): Promise<RoleResponseDto[]> {
    return this.roles.list();
  }

  @Get('roles/:id')
  @RequirePermissions('roles.view')
  @ApiOperation({ summary: 'One role' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<RoleResponseDto> {
    return this.roles.get(id);
  }

  @Post('roles')
  @RequirePermissions('roles.manage')
  @ApiOperation({ summary: 'Create a custom role' })
  @ApiConflictResponse({ description: 'ROLE_NAME_TAKEN' })
  create(@Body() dto: CreateRoleDto): Promise<RoleResponseDto> {
    return this.roles.create(dto);
  }

  @Patch('roles/:id')
  @RequirePermissions('roles.manage')
  @ApiOperation({ summary: 'Rename a role or change its permissions' })
  @ApiUnprocessableEntityResponse({ description: 'OWNER_ROLE_LOCKED' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoleDto,
  ): Promise<RoleResponseDto> {
    return this.roles.update(id, dto);
  }

  @Delete('roles/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('roles.manage')
  @ApiOperation({ summary: 'Delete a custom role that no member holds' })
  @ApiConflictResponse({ description: 'ROLE_IN_USE' })
  @ApiUnprocessableEntityResponse({ description: 'SYSTEM_ROLE' })
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.roles.remove(id);
  }
}
