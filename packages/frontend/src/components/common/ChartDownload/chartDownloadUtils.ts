import { ChartType, type ParametersValuesMap } from '@lightdash/common';
import { isEqual } from 'es-toolkit/compat';
import JsPDF from 'jspdf';
import { type EChartsInstance } from '../../EChartsReactWrapper';

const FILE_NAME = 'lightdash_chart';
export const CHART_TYPES_WITHOUT_IMAGE_EXPORT = [
    ChartType.CUSTOM,
    ChartType.BIG_NUMBER,
    ChartType.TABLE,
    ChartType.MAP,
    // Sandboxed iframe — the echarts capture path can't reach it.
    ChartType.DATA_APP_VIZ,
];

export const CHART_TYPES_WITHOUT_DATA_EXPORT: ChartType[] = Object.values(
    ChartType,
).filter((type) => type !== ChartType.TABLE);

/**
 * Whether a dashboard tile matches the saved custom chart the backend exports.
 */
export const isSavedDataAppVizDashboardImageExportAvailable = ({
    chartType,
    canExportData,
    hasDashboardFilters,
    hasParameterOverrides,
    hasUnpublishedChanges,
    hasDateZoom,
    hasDashboardColorPalette,
    isEmbedded,
    isMinimal,
}: {
    chartType: ChartType;
    canExportData: boolean;
    hasDashboardFilters: boolean;
    hasParameterOverrides: boolean;
    hasUnpublishedChanges: boolean;
    hasDateZoom: boolean;
    hasDashboardColorPalette: boolean;
    isEmbedded: boolean;
    isMinimal: boolean;
}) =>
    chartType === ChartType.DATA_APP_VIZ &&
    canExportData &&
    !hasDashboardFilters &&
    !hasParameterOverrides &&
    !hasUnpublishedChanges &&
    !hasDateZoom &&
    !hasDashboardColorPalette &&
    !isEmbedded &&
    !isMinimal;

/**
 * Whether a tile ran with parameter values other than the ones saved on its chart.
 */
export const hasDashboardTileParameterOverrides = ({
    usedParameterValues,
    dashboardValues,
    chartSavedValues,
}: {
    usedParameterValues: ParametersValuesMap;
    dashboardValues: ParametersValuesMap;
    chartSavedValues: ParametersValuesMap;
}): boolean =>
    Object.entries(usedParameterValues).some(([key, usedValue]) => {
        if (key in dashboardValues) {
            return !isEqual(dashboardValues[key], chartSavedValues[key]);
        }
        // A definition default takes precedence over the chart-saved value.
        return (
            chartSavedValues[key] !== undefined &&
            !isEqual(usedValue, chartSavedValues[key])
        );
    });

export enum DownloadType {
    JPEG = 'JPEG',
    PNG = 'PNG',
    SVG = 'SVG',
    PDF = 'PDF',
    JSON = 'JSON',
}

const IMAGE_EXPORT_SCALE = 3;
// Largest canvas iOS Safari can draw; other browsers allow more.
const MAX_CANVAS_PIXELS = 4096 * 4096;

const getImageExportScale = (width: number, height: number): number =>
    Math.max(
        1,
        Math.min(
            IMAGE_EXPORT_SCALE,
            Math.sqrt(MAX_CANVAS_PIXELS / (width * height)),
        ),
    );

export const chartToBase64Image = async (
    chartInstance: EChartsInstance,
    type: 'jpeg' | 'png' = 'png',
    isBackgroundTransparent: boolean = false,
): Promise<string> => {
    const width = chartInstance.getWidth();
    const height = chartInstance.getHeight();
    const scale = getImageExportScale(width, height);

    return new Promise((resolve, reject) => {
        const img = document.createElement('img');
        img.onerror = () => {
            reject(new Error('Unable to load chart for rasterization'));
        };
        img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = Math.floor(width * scale);
            canvas.height = Math.floor(height * scale);
            const ctx = canvas.getContext('2d');
            if (ctx) {
                if (
                    type === 'jpeg' ||
                    (type === 'png' && !isBackgroundTransparent)
                ) {
                    ctx.fillStyle = 'white';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                }
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                try {
                    const data = canvas.toDataURL(`image/${type}`);
                    resolve(data);
                } catch (e: any) {
                    reject(e);
                }
            } else {
                reject(new Error('Could not get canvas context'));
            }
        };
        // Large charts use the canvas renderer, which returns a bitmap here
        // and needs the scale; the SVG renderer ignores it.
        img.src = chartInstance.getDataURL({ pixelRatio: scale });
    });
};

export function downloadImage(base64: string, name?: string) {
    const link = document.createElement('a');
    link.href = base64;
    link.download = name || FILE_NAME;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

/**
 * Fetch an image URL, then download it using a temporary same-origin blob URL.
 */
export async function downloadImageUrl(url: string, name?: string) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error('Unable to download chart image');
    }

    const objectUrl = URL.createObjectURL(await response.blob());
    downloadImage(objectUrl, name);
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}

export function downloadJson(object: Object) {
    const data = JSON.stringify(object);
    const blob = new Blob([data], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${FILE_NAME}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

export function downloadPdf(
    base64: string,
    width: number,
    height: number,
    name?: string,
) {
    const padding: number = 20;
    let doc: JsPDF;
    if (width > height) {
        doc = new JsPDF('l', 'mm', [width + padding * 2, height + padding * 2]);
    } else {
        doc = new JsPDF('p', 'mm', [height + padding * 2, width + padding * 2]);
    }
    doc.addImage({
        imageData: base64,
        x: padding,
        y: padding,
        width,
        height,
        // Without this, jsPDF embeds the image as uncompressed pixels.
        compression: 'FAST',
    });
    doc.save(name || FILE_NAME);
}
