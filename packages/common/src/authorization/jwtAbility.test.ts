import { Ability, AbilityBuilder, subject } from '@casl/ability';
import { type CreateEmbedJwt } from '../ee';
import { type OssEmbed } from '../types/auth';
import { applyEmbeddedAbility } from './jwtAbility';
import { type CaslSubjectNames, type MemberAbility } from './types';

const createEmbedJwt = (overrides?: {
    content?: Partial<CreateEmbedJwt['content']>;
    exp?: number;
    iat?: number;
    userAttributes?: { [key: string]: string };
    user?: CreateEmbedJwt['user'];
}): CreateEmbedJwt => {
    const baseContent = {
        type: 'dashboard',
        dashboardUuid: 'dashboard-uuid-1',
        canExportCsv: false,
        canExportImages: false,
        canExportPagePdf: false,
        canDateZoom: false,
        canExplore: false,
        canViewUnderlyingData: false,
    };

    const { content: contentOverrides, ...otherOverrides } = overrides || {};

    return {
        content: {
            ...baseContent,
            ...contentOverrides,
        } as CreateEmbedJwt['content'],
        exp: Date.now() / 1000 + 3600, // 1 hour from now
        ...otherOverrides,
    };
};
const organization = {
    organizationUuid: 'organization-uuid-1',
    name: 'Organization 1',
};

const embed: OssEmbed = {
    organization,
    projectUuid: 'project-uuid-1',
    encodedSecret: 'encoded-secret',
    dashboardUuids: ['dashboard-uuid-1'],
    allowAllDashboards: false,
    chartUuids: [],
    allowAllCharts: false,
    allowAllApps: false,
    appUuids: [],
    createdAt: '2021-01-01',
    user: {
        firstName: 'John',
        lastName: 'Doe',
        userUuid: 'user-uuid-1',
    },
};

const defineAbilityForEmbedUser = (
    embedUser: CreateEmbedJwt,
    dashboardUuid: string,
): MemberAbility => {
    const builder = new AbilityBuilder<MemberAbility>(Ability);
    const externalId = 'external-id-1';
    applyEmbeddedAbility(
        embedUser,
        { dashboardUuid, type: 'dashboard', chartUuids: [], explores: [] },
        embed,
        externalId,
        builder,
    );
    return builder.build();
};

describe('Embedded dashboard abilities', () => {
    const dashboardUuid = 'dashboard-uuid-1';
    const projectUuid = 'project-uuid-1';

    describe('Base abilities', () => {
        it('should allow viewing the specified dashboard', () => {
            const embedUser = createEmbedJwt();
            const ability = defineAbilityForEmbedUser(embedUser, dashboardUuid);

            expect(
                ability.can(
                    'view',
                    subject('Dashboard', {
                        dashboardUuid,
                        organizationUuid: organization.organizationUuid,
                    }),
                ),
            ).toBe(true);
        });

        it('should not allow viewing private saved charts', () => {
            const embedUser = createEmbedJwt();
            const ability = defineAbilityForEmbedUser(embedUser, dashboardUuid);

            expect(
                ability.can(
                    'view',
                    subject('SavedChart', {
                        projectUuid,
                        inheritsFromOrgOrProject: false,
                    }),
                ),
            ).toBe(false);
        });

        it('should not allow viewing saved charts from different projects', () => {
            const embedUser = createEmbedJwt();
            const ability = defineAbilityForEmbedUser(embedUser, dashboardUuid);

            expect(
                ability.can(
                    'view',
                    subject('SavedChart', {
                        projectUuid: 'different-project-uuid',
                        inheritsFromOrgOrProject: true,
                    }),
                ),
            ).toBe(false);
        });

        it('should handle missing optional properties gracefully', () => {
            const embedUser: CreateEmbedJwt = {
                content: {
                    type: 'dashboard',
                    dashboardUuid: 'dashboard-uuid-1',
                },
                exp: Date.now() / 1000 + 3600,
            };
            const ability = defineAbilityForEmbedUser(embedUser, dashboardUuid);

            // Base abilities should still work
            expect(
                ability.can(
                    'view',
                    subject('Dashboard', {
                        dashboardUuid,
                        organizationUuid: organization.organizationUuid,
                    }),
                ),
            ).toBe(true);

            // Export abilities default to false, except page PDF
            expect(
                ability.can(
                    'export',
                    subject('Dashboard', {
                        type: 'csv',
                        organizationUuid: organization.organizationUuid,
                    }),
                ),
            ).toBe(false);
            expect(
                ability.can(
                    'export',
                    subject('Dashboard', {
                        type: 'pdf',
                        organizationUuid: organization.organizationUuid,
                        metadata: { dashboardUuid },
                    }),
                ),
            ).toBe(true);
            expect(
                ability.can(
                    'export',
                    subject('Dashboard', {
                        type: 'images',
                        organizationUuid: organization.organizationUuid,
                        metadata: { dashboardUuid },
                    }),
                ),
            ).toBe(false);

            // Date zoom should default to false
            expect(
                ability.can(
                    'view',
                    subject('Dashboard', { canDateZoom: true }),
                ),
            ).toBe(false);

            // Underlying data should default to false
            expect(
                ability.can(
                    'view',
                    subject('UnderlyingData', {
                        organizationUuid: organization.organizationUuid,
                        projectUuid,
                    }),
                ),
            ).toBe(false);
        });
    });

    describe('Export abilities', () => {
        describe('CSV export', () => {
            it('should allow CSV export when canExportCsv is true', () => {
                const embedUser = createEmbedJwt({
                    content: { canExportCsv: true },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'export',
                        subject('Dashboard', {
                            type: 'csv',
                            organizationUuid: organization.organizationUuid,
                        }),
                    ),
                ).toBe(true);
            });

            it('should not allow CSV export when canExportCsv is false', () => {
                const embedUser = createEmbedJwt({
                    content: { canExportCsv: false },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'export',
                        subject('Dashboard', {
                            type: 'csv',
                            organizationUuid: organization.organizationUuid,
                        }),
                    ),
                ).toBe(false);
            });
        });

        describe('Dashboard-level CSV/XLSX export (Export all)', () => {
            it('should allow managing ExportCsv for the bound dashboard when canExportDashboardCsv is true', () => {
                const embedUser = createEmbedJwt({
                    content: { canExportDashboardCsv: true },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'manage',
                        subject('ExportCsv', {
                            organizationUuid: organization.organizationUuid,
                            projectUuid: embed.projectUuid,
                            metadata: {
                                dashboardUuid,
                                dashboardName: 'Dashboard 1',
                            },
                        }),
                    ),
                ).toBe(true);

                expect(
                    ability.can(
                        'view',
                        subject('JobStatus', {
                            organizationUuid: organization.organizationUuid,
                            projectUuid: embed.projectUuid,
                            createdByUserUuid: 'external-id-1',
                        }),
                    ),
                ).toBe(true);
            });

            it('should not allow managing ExportCsv for a different dashboard', () => {
                const embedUser = createEmbedJwt({
                    content: { canExportDashboardCsv: true },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'manage',
                        subject('ExportCsv', {
                            organizationUuid: organization.organizationUuid,
                            projectUuid: embed.projectUuid,
                            metadata: {
                                dashboardUuid: 'some-other-dashboard',
                                dashboardName: 'Other dashboard',
                            },
                        }),
                    ),
                ).toBe(false);
            });

            it('should not allow managing ExportCsv when canExportDashboardCsv is false', () => {
                const embedUser = createEmbedJwt({
                    content: { canExportDashboardCsv: false },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'manage',
                        subject('ExportCsv', {
                            organizationUuid: organization.organizationUuid,
                            projectUuid: embed.projectUuid,
                            metadata: {
                                dashboardUuid,
                                dashboardName: 'Dashboard 1',
                            },
                        }),
                    ),
                ).toBe(false);
            });
        });

        describe('PDF export', () => {
            it('should allow PDF export when canExportPagePdf is true', () => {
                const embedUser = createEmbedJwt({
                    content: { canExportPagePdf: true },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'export',
                        subject('Dashboard', {
                            type: 'pdf',
                            organizationUuid: organization.organizationUuid,
                            metadata: { dashboardUuid },
                        }),
                    ),
                ).toBe(true);
            });

            it('should not allow PDF export when canExportPagePdf is false', () => {
                const embedUser = createEmbedJwt({
                    content: { canExportPagePdf: false },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'export',
                        subject('Dashboard', {
                            type: 'pdf',
                            organizationUuid: organization.organizationUuid,
                            metadata: { dashboardUuid },
                        }),
                    ),
                ).toBe(false);
            });

            it('should scope PDF export to the token dashboard', () => {
                const embedUser = createEmbedJwt({
                    content: { canExportPagePdf: true },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'export',
                        subject('Dashboard', {
                            type: 'pdf',
                            organizationUuid: organization.organizationUuid,
                            metadata: { dashboardUuid: 'other-dashboard' },
                        }),
                    ),
                ).toBe(false);
            });

            it('should let PDF exporters poll their own export jobs', () => {
                const embedUser = createEmbedJwt({
                    content: { canExportPagePdf: true },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'view',
                        subject('JobStatus', {
                            organizationUuid: organization.organizationUuid,
                            projectUuid: embed.projectUuid,
                            createdByUserUuid: 'external-id-1',
                        }),
                    ),
                ).toBe(true);
            });
        });

        describe('Images export', () => {
            it('should allow images export when canExportImages is true', () => {
                const embedUser = createEmbedJwt({
                    content: { canExportImages: true },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'export',
                        subject('Dashboard', {
                            type: 'images',
                            organizationUuid: organization.organizationUuid,
                            metadata: { dashboardUuid },
                        }),
                    ),
                ).toBe(true);
            });

            it('should not allow images export when canExportImages is false', () => {
                const embedUser = createEmbedJwt({
                    content: { canExportImages: false },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'export',
                        subject('Dashboard', {
                            type: 'images',
                            organizationUuid: organization.organizationUuid,
                            metadata: { dashboardUuid },
                        }),
                    ),
                ).toBe(false);
            });

            it('should scope images export to the token dashboard', () => {
                const embedUser = createEmbedJwt({
                    content: { canExportImages: true },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'export',
                        subject('Dashboard', {
                            type: 'images',
                            organizationUuid: organization.organizationUuid,
                            metadata: { dashboardUuid: 'other-dashboard' },
                        }),
                    ),
                ).toBe(false);
            });

            it('should let image exporters poll their own export jobs', () => {
                const embedUser = createEmbedJwt({
                    content: { canExportImages: true, canExportPagePdf: false },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'view',
                        subject('JobStatus', {
                            organizationUuid: organization.organizationUuid,
                            projectUuid: embed.projectUuid,
                            createdByUserUuid: 'external-id-1',
                        }),
                    ),
                ).toBe(true);
            });
        });

        describe('Multiple export formats', () => {
            it('should allow all export formats when all are enabled', () => {
                const embedUser = createEmbedJwt({
                    content: {
                        canExportCsv: true,
                        canExportPagePdf: true,
                        canExportImages: true,
                    },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'export',
                        subject('Dashboard', {
                            type: 'csv',
                            organizationUuid: organization.organizationUuid,
                        }),
                    ),
                ).toBe(true);
                expect(
                    ability.can(
                        'export',
                        subject('Dashboard', {
                            type: 'pdf',
                            organizationUuid: organization.organizationUuid,
                            metadata: { dashboardUuid },
                        }),
                    ),
                ).toBe(true);
                expect(
                    ability.can(
                        'export',
                        subject('Dashboard', {
                            type: 'images',
                            organizationUuid: organization.organizationUuid,
                            metadata: { dashboardUuid },
                        }),
                    ),
                ).toBe(true);
            });

            it('should allow only CSV and PDF when images is disabled', () => {
                const embedUser = createEmbedJwt({
                    content: {
                        type: 'dashboard',
                        dashboardUuid,
                        canExportCsv: true,
                        canExportPagePdf: true,
                        canExportImages: false,
                    },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'export',
                        subject('Dashboard', {
                            type: 'csv',
                            organizationUuid: organization.organizationUuid,
                        }),
                    ),
                ).toBe(true);
                expect(
                    ability.can(
                        'export',
                        subject('Dashboard', {
                            type: 'pdf',
                            organizationUuid: organization.organizationUuid,
                            metadata: { dashboardUuid },
                        }),
                    ),
                ).toBe(true);
                expect(
                    ability.can(
                        'export',
                        subject('Dashboard', {
                            type: 'images',
                            organizationUuid: organization.organizationUuid,
                            metadata: { dashboardUuid },
                        }),
                    ),
                ).toBe(false);
            });

            it('should not allow any exports when all are disabled', () => {
                const embedUser = createEmbedJwt({
                    content: {
                        canExportCsv: false,
                        canExportPagePdf: false,
                        canExportImages: false,
                    },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'export',
                        subject('Dashboard', {
                            type: 'csv',
                            organizationUuid: organization.organizationUuid,
                        }),
                    ),
                ).toBe(false);
                expect(
                    ability.can(
                        'export',
                        subject('Dashboard', {
                            type: 'pdf',
                            organizationUuid: organization.organizationUuid,
                            metadata: { dashboardUuid },
                        }),
                    ),
                ).toBe(false);
                expect(
                    ability.can(
                        'export',
                        subject('Dashboard', {
                            type: 'images',
                            organizationUuid: organization.organizationUuid,
                            metadata: { dashboardUuid },
                        }),
                    ),
                ).toBe(false);
            });
        });
    });

    describe('Dashboard abilities', () => {
        describe('Date zoom', () => {
            it('should allow date zoom when canDateZoom is true', () => {
                const embedUser = createEmbedJwt({
                    content: { canDateZoom: true },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'view',
                        subject('Dashboard', {
                            dateZoom: true,
                            organizationUuid: organization.organizationUuid,
                        }),
                    ),
                ).toBe(true);
            });

            it('should not allow date zoom when canDateZoom is false', () => {
                const embedUser = createEmbedJwt({
                    content: { canDateZoom: false },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'view',
                        subject('Dashboard', { dateZoom: true }),
                    ),
                ).toBe(false);
            });

            it('should handle undefined canDateZoom as false', () => {
                const embedUser = createEmbedJwt({
                    content: { canDateZoom: undefined },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'view',
                        subject('Dashboard', { canDateZoom: true }),
                    ),
                ).toBe(false);
            });
        });

        describe('Underlying data', () => {
            it('should allow viewing underlying data when canViewUnderlyingData is true', () => {
                const embedUser = createEmbedJwt({
                    content: { canViewUnderlyingData: true },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'view',
                        subject('UnderlyingData', {
                            organizationUuid: organization.organizationUuid,
                            projectUuid,
                        }),
                    ),
                ).toBe(true);
            });

            it('should not allow viewing underlying data when canViewUnderlyingData is false', () => {
                const embedUser = createEmbedJwt({
                    content: { canViewUnderlyingData: false },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'view',
                        subject('UnderlyingData', {
                            organizationUuid: organization.organizationUuid,
                            projectUuid,
                        }),
                    ),
                ).toBe(false);
            });

            it('should handle undefined canViewUnderlyingData as false', () => {
                const embedUser = createEmbedJwt({
                    content: { canViewUnderlyingData: undefined },
                });
                const ability = defineAbilityForEmbedUser(
                    embedUser,
                    dashboardUuid,
                );

                expect(
                    ability.can(
                        'view',
                        subject('UnderlyingData', {
                            organizationUuid: organization.organizationUuid,
                            projectUuid,
                        }),
                    ),
                ).toBe(false);
            });
        });
    });

    describe('Explore abilities', () => {
        it('should allow viewing Explore domains when canExplore is true', () => {
            const embedUser = createEmbedJwt({
                content: { canExplore: true },
            });
            const ability = defineAbilityForEmbedUser(embedUser, dashboardUuid);

            expect(
                ability.can(
                    'view',
                    subject('Explore', {
                        organizationUuid: organization.organizationUuid,
                        projectUuid,
                    }),
                ),
            ).toBe(true);
            expect(
                ability.can(
                    'view',
                    subject('Project', {
                        organizationUuid: organization.organizationUuid,
                        projectUuid,
                    }),
                ),
            ).toBe(true);
        });

        it('should not allow viewing Explore domains when canExplore is false', () => {
            const embedUser = createEmbedJwt({
                content: { canExplore: false },
            });
            const ability = defineAbilityForEmbedUser(embedUser, dashboardUuid);

            expect(
                ability.can(
                    'view',
                    subject('Explore', {
                        organizationUuid: organization.organizationUuid,
                        projectUuid,
                    }),
                ),
            ).toBe(false);
            expect(
                ability.can(
                    'view',
                    subject('Project', {
                        organizationUuid: organization.organizationUuid,
                        projectUuid,
                    }),
                ),
            ).toBe(true);
        });

        it('should not allow viewing Explore domains when canExplore is undefined', () => {
            const embedUser = createEmbedJwt({
                content: { canExplore: undefined },
            });
            const ability = defineAbilityForEmbedUser(embedUser, dashboardUuid);

            expect(
                ability.can(
                    'view',
                    subject('Explore', {
                        organizationUuid: organization.organizationUuid,
                        projectUuid,
                    }),
                ),
            ).toBe(false);
            expect(
                ability.can(
                    'view',
                    subject('Project', {
                        organizationUuid: organization.organizationUuid,
                        projectUuid,
                    }),
                ),
            ).toBe(true);
        });

        it('should not allow viewing Explore domains for different projects', () => {
            const embedUser = createEmbedJwt({
                content: { canExplore: true },
            });
            const ability = defineAbilityForEmbedUser(embedUser, dashboardUuid);

            expect(
                ability.can(
                    'view',
                    subject('Explore', {
                        organizationUuid: organization.organizationUuid,
                        projectUuid: 'different-project-uuid',
                    }),
                ),
            ).toBe(false);
            expect(
                ability.can(
                    'view',
                    subject('Project', {
                        organizationUuid: organization.organizationUuid,
                        projectUuid: 'different-project-uuid',
                    }),
                ),
            ).toBe(false);
        });
    });
});

const defineAbilityForDataAppEmbedUser = (
    embedUser: CreateEmbedJwt,
    appUuid: string,
): MemberAbility => {
    const builder = new AbilityBuilder<MemberAbility>(Ability);
    applyEmbeddedAbility(
        embedUser,
        { appUuid, type: 'dataApp', chartUuids: [], explores: [] },
        embed,
        'external-id-1',
        builder,
    );
    return builder.build();
};

describe('Embedded data app abilities', () => {
    const appUuid = 'app-uuid-1';
    const projectUuid = 'project-uuid-1';
    const dataAppEmbedUser: CreateEmbedJwt = {
        content: { type: 'dataApp', appUuid },
        exp: Date.now() / 1000 + 3600,
    };

    it('grants unconstrained view:Explore so the app can run arbitrary queries', () => {
        const ability = defineAbilityForDataAppEmbedUser(
            dataAppEmbedUser,
            appUuid,
        );
        expect(
            ability.can(
                'view',
                subject('Explore', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid,
                }),
            ),
        ).toBe(true);
        // Unconstrained: any explore name is allowed (NOT scoped like the
        // chart grant's exploreNames: { $all: ... }).
        expect(
            ability.can(
                'view',
                subject('Explore', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid,
                    exploreNames: ['some_arbitrary_explore'],
                }),
            ),
        ).toBe(true);
    });

    it('grants view:SavedChart only for the charts the app links', () => {
        const builder = new AbilityBuilder<MemberAbility>(Ability);
        applyEmbeddedAbility(
            dataAppEmbedUser,
            {
                appUuid,
                type: 'dataApp',
                chartUuids: ['linked-1', 'linked-2'],
                explores: [],
            },
            embed,
            'external-id-1',
            builder,
        );
        const ability = builder.build();
        const canViewChart = (chartUuid: string, chartProjectUuid: string) =>
            ability.can(
                'view',
                subject('SavedChart', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid: chartProjectUuid,
                    access: [{ chartUuid }],
                }),
            );

        expect(canViewChart('linked-1', projectUuid)).toBe(true);
        expect(canViewChart('linked-2', projectUuid)).toBe(true);
        expect(canViewChart('other-chart', projectUuid)).toBe(false);
        expect(canViewChart('linked-1', 'other-project-uuid')).toBe(false);
    });

    it('grants no view:SavedChart when the app links no charts', () => {
        const ability = defineAbilityForDataAppEmbedUser(
            dataAppEmbedUser,
            appUuid,
        );
        expect(
            ability.can(
                'view',
                subject('SavedChart', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid,
                    access: [{ chartUuid: 'any-chart' }],
                }),
            ),
        ).toBe(false);
        expect(ability.can('view', 'SavedChart')).toBe(false);
    });

    it('grants view:DataApp for the named app (scoped) + view:Project', () => {
        const ability = defineAbilityForDataAppEmbedUser(
            dataAppEmbedUser,
            appUuid,
        );
        // Scoped to the named app: the subject must carry metadata.appUuid.
        expect(
            ability.can(
                'view',
                subject('DataApp', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid,
                    metadata: { appUuid },
                }),
            ),
        ).toBe(true);
        // A DIFFERENT app is NOT authorized by this JWT (per-app scoping —
        // prevents a JWT for app A minting app B's preview token).
        expect(
            ability.can(
                'view',
                subject('DataApp', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid,
                    metadata: { appUuid: 'a-different-app-uuid' },
                }),
            ),
        ).toBe(false);
        expect(
            ability.can(
                'view',
                subject('Project', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid,
                }),
            ),
        ).toBe(true);
    });

    it('does not grant access to a different project', () => {
        const ability = defineAbilityForDataAppEmbedUser(
            dataAppEmbedUser,
            appUuid,
        );
        expect(
            ability.can(
                'view',
                subject('Explore', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid: 'different-project-uuid',
                }),
            ),
        ).toBe(false);
        expect(
            ability.can(
                'view',
                subject('DataApp', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid: 'different-project-uuid',
                    metadata: { appUuid },
                }),
            ),
        ).toBe(false);
    });
});

const defineAbilityForAiAgentEmbedUser = (
    embedUser: CreateEmbedJwt,
    agentUuid: string,
): MemberAbility => {
    const builder = new AbilityBuilder<MemberAbility>(Ability);
    applyEmbeddedAbility(
        embedUser,
        { agentUuid, type: 'aiAgent', chartUuids: [], explores: [] },
        embed,
        'external-id-1',
        builder,
    );
    return builder.build();
};

describe('Embedded AI agent abilities', () => {
    const agentUuid = 'agent-uuid-1';
    const projectUuid = 'project-uuid-1';
    const aiAgentEmbedUser: CreateEmbedJwt = {
        content: { type: 'aiAgent', agentUuid },
        exp: Date.now() / 1000 + 3600,
    };

    it('grants view:Project for the embedded agent project', () => {
        const ability = defineAbilityForAiAgentEmbedUser(
            aiAgentEmbedUser,
            agentUuid,
        );

        expect(
            ability.can(
                'view',
                subject('Project', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid,
                }),
            ),
        ).toBe(true);
    });

    it('does not grant view:Explore unless the token enables canExplore', () => {
        const ability = defineAbilityForAiAgentEmbedUser(
            aiAgentEmbedUser,
            agentUuid,
        );

        expect(
            ability.can(
                'view',
                subject('Explore', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid,
                }),
            ),
        ).toBe(false);
    });

    it('grants view:Explore when the token enables canExplore', () => {
        const ability = defineAbilityForAiAgentEmbedUser(
            {
                ...aiAgentEmbedUser,
                content: {
                    type: 'aiAgent',
                    agentUuid,
                    canExplore: true,
                },
            },
            agentUuid,
        );

        expect(
            ability.can(
                'view',
                subject('Explore', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid,
                }),
            ),
        ).toBe(true);
    });

    it.each([undefined, false])(
        'does not grant view:EmbedAiAgentDebug when canViewDebugInfo is %s',
        (canViewDebugInfo) => {
            const ability = defineAbilityForAiAgentEmbedUser(
                {
                    ...aiAgentEmbedUser,
                    content: { type: 'aiAgent', agentUuid, canViewDebugInfo },
                },
                agentUuid,
            );

            expect(
                ability.can(
                    'view',
                    subject('EmbedAiAgentDebug', {
                        organizationUuid: organization.organizationUuid,
                        projectUuid,
                    }),
                ),
            ).toBe(false);
        },
    );

    it('grants view:EmbedAiAgentDebug for the embed project when the token enables canViewDebugInfo', () => {
        const ability = defineAbilityForAiAgentEmbedUser(
            {
                ...aiAgentEmbedUser,
                content: {
                    type: 'aiAgent',
                    agentUuid,
                    canViewDebugInfo: true,
                },
            },
            agentUuid,
        );

        expect(
            ability.can(
                'view',
                subject('EmbedAiAgentDebug', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid,
                }),
            ),
        ).toBe(true);
        expect(
            ability.can(
                'view',
                subject('EmbedAiAgentDebug', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid: 'different-project-uuid',
                }),
            ),
        ).toBe(false);
    });

    it('ignores canViewDebugInfo in roles mode', () => {
        const ability = defineAbilityForAiAgentEmbedUser(
            {
                ...aiAgentEmbedUser,
                content: {
                    type: 'aiAgent',
                    agentUuid,
                    canViewDebugInfo: true,
                },
                writeActions: {
                    userUuid: 'actor',
                    spaceUuid: 'space',
                    permissionsMode: 'roles',
                },
            },
            agentUuid,
        );

        expect(
            ability.can(
                'view',
                subject('EmbedAiAgentDebug', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid,
                }),
            ),
        ).toBe(false);
    });

    it('does not grant access to a different project', () => {
        const ability = defineAbilityForAiAgentEmbedUser(
            aiAgentEmbedUser,
            agentUuid,
        );

        expect(
            ability.can(
                'view',
                subject('Explore', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid: 'different-project-uuid',
                }),
            ),
        ).toBe(false);
        expect(
            ability.can(
                'view',
                subject('Project', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid: 'different-project-uuid',
                }),
            ),
        ).toBe(false);
    });

    const abilityWithActorScopes = (resources: CaslSubjectNames[]) => {
        const builder = new AbilityBuilder<MemberAbility>(Ability);
        resources.forEach((resource) =>
            builder.can('view', resource, {
                organizationUuid: organization.organizationUuid,
                projectUuid,
            }),
        );
        applyEmbeddedAbility(
            aiAgentEmbedUser,
            { agentUuid, type: 'aiAgent', chartUuids: [], explores: [] },
            embed,
            'external-id-1',
            builder,
        );
        return builder.build();
    };
    const ownJob = subject('JobStatus', {
        organizationUuid: organization.organizationUuid,
        projectUuid,
        createdByUserUuid: 'external-id-1',
    });

    it('lets the embed poll its own jobs when it can download results', () => {
        const ability = abilityWithActorScopes(['EmbedCsvExport']);
        expect(ability.can('view', ownJob)).toBe(true);
        expect(
            ability.can(
                'view',
                subject('JobStatus', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid,
                    createdByUserUuid: 'someone-else',
                }),
            ),
        ).toBe(false);
    });

    it('does not grant job polling without the download scope', () => {
        expect(abilityWithActorScopes([]).can('view', ownJob)).toBe(false);
    });
});

const defineAbilityForMetricsCatalogEmbedUser = (
    embedUser: CreateEmbedJwt,
): MemberAbility => {
    const builder = new AbilityBuilder<MemberAbility>(Ability);
    applyEmbeddedAbility(
        embedUser,
        { type: 'metricsCatalog', chartUuids: [], explores: [] },
        embed,
        'external-id-1',
        builder,
    );
    return builder.build();
};

describe('Embedded metrics catalog abilities', () => {
    const projectUuid = 'project-uuid-1';
    const metricsCatalogEmbedUser: CreateEmbedJwt = {
        content: { type: 'metricsCatalog' },
        exp: Date.now() / 1000 + 3600,
    };

    it('grants view:Project for the embedded metrics catalog project', () => {
        const ability = defineAbilityForMetricsCatalogEmbedUser(
            metricsCatalogEmbedUser,
        );

        expect(
            ability.can(
                'view',
                subject('Project', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid,
                }),
            ),
        ).toBe(true);
    });

    it('grants view:Tags for catalog filters', () => {
        const ability = defineAbilityForMetricsCatalogEmbedUser(
            metricsCatalogEmbedUser,
        );

        expect(
            ability.can(
                'view',
                subject('Tags', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid,
                }),
            ),
        ).toBe(true);
    });

    it('grants view:SpotlightTableConfig for catalog columns', () => {
        const ability = defineAbilityForMetricsCatalogEmbedUser(
            metricsCatalogEmbedUser,
        );

        expect(
            ability.can(
                'view',
                subject('SpotlightTableConfig', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid,
                }),
            ),
        ).toBe(true);
    });

    it('does not grant view:Explore unless the token enables canExplore', () => {
        const ability = defineAbilityForMetricsCatalogEmbedUser(
            metricsCatalogEmbedUser,
        );

        expect(
            ability.can(
                'view',
                subject('Explore', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid,
                }),
            ),
        ).toBe(false);
    });

    it('grants view:Explore when the token enables canExplore', () => {
        const ability = defineAbilityForMetricsCatalogEmbedUser({
            ...metricsCatalogEmbedUser,
            content: {
                type: 'metricsCatalog',
                canExplore: true,
            },
        });

        expect(
            ability.can(
                'view',
                subject('Explore', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid,
                }),
            ),
        ).toBe(true);
    });

    describe('explore exports', () => {
        const exploreEmbedUser: CreateEmbedJwt = {
            ...metricsCatalogEmbedUser,
            content: { type: 'metricsCatalog', canExplore: true },
        };
        const abilityWithActorScopes = (
            embedUser: CreateEmbedJwt,
            resources: CaslSubjectNames[],
        ) => {
            const builder = new AbilityBuilder<MemberAbility>(Ability);
            resources.forEach((resource) =>
                builder.can('view', resource, {
                    organizationUuid: organization.organizationUuid,
                    projectUuid,
                }),
            );
            applyEmbeddedAbility(
                embedUser,
                { type: 'metricsCatalog', chartUuids: [], explores: [] },
                embed,
                'external-id-1',
                builder,
            );
            return builder.build();
        };
        const exportChart = (type: 'csv' | 'images') =>
            subject('SavedChart', {
                organizationUuid: organization.organizationUuid,
                type,
            });
        const ownJob = subject('JobStatus', {
            organizationUuid: organization.organizationUuid,
            projectUuid,
            createdByUserUuid: 'external-id-1',
        });

        it('grants csv export and job polling with the csv export scope', () => {
            const ability = abilityWithActorScopes(exploreEmbedUser, [
                'EmbedCsvExport',
            ]);
            expect(ability.can('export', exportChart('csv'))).toBe(true);
            expect(ability.can('export', exportChart('images'))).toBe(false);
            expect(ability.can('view', ownJob)).toBe(true);
        });

        it('grants image export with the image export scope', () => {
            const ability = abilityWithActorScopes(exploreEmbedUser, [
                'EmbedImageExport',
            ]);
            expect(ability.can('export', exportChart('images'))).toBe(true);
            expect(ability.can('export', exportChart('csv'))).toBe(false);
            expect(ability.can('view', ownJob)).toBe(false);
        });

        it('does not grant exports without the scopes', () => {
            const ability = abilityWithActorScopes(exploreEmbedUser, []);
            expect(ability.can('export', exportChart('csv'))).toBe(false);
            expect(ability.can('export', exportChart('images'))).toBe(false);
        });

        it('does not grant exports when explore is not allowed', () => {
            const ability = abilityWithActorScopes(metricsCatalogEmbedUser, [
                'EmbedCsvExport',
                'EmbedImageExport',
            ]);
            expect(ability.can('export', exportChart('csv'))).toBe(false);
            expect(ability.can('export', exportChart('images'))).toBe(false);
        });
    });

    it('does not grant access to a different project', () => {
        const ability = defineAbilityForMetricsCatalogEmbedUser(
            metricsCatalogEmbedUser,
        );

        expect(
            ability.can(
                'view',
                subject('Project', {
                    organizationUuid: organization.organizationUuid,
                    projectUuid: 'different-project-uuid',
                }),
            ),
        ).toBe(false);
    });
});
