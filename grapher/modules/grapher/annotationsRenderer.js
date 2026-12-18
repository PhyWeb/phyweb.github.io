import { formatNumber, formatUnit } from '../../../common/formatter.js';
import { escapeHtml } from '../../../common/common.js';
import { normalizeTextAnnotationStyle } from './annotationInteractionUI.js';

const SELECTED_STROKE_COLOR = '#3273dc';

/**
 * Échappe les caractères spéciaux et convertit les retours à la ligne en <br/>
 * pour un rendu SVG pur Highcharts (sans foreignObject / compatible export).
 * @param {string} text
 * @returns {string}
 */
export function formatTextAnnotationSVG(text) {
  const safe = String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return safe.replace(/\r?\n/g, '<br/>');
}

export default class AnnotationsRenderer {
  constructor(grapher) {
    this.grapher = grapher;
  }

  /**
   * Dessine une pointe de flèche triangulaire orientée de (fromX, fromY) vers (toX, toY).
   */
  _drawArrowhead(fromX, fromY, toX, toY, color, scale = 1, targetChart = this.grapher.chart, zIndex = 5) {
    const dx = toX - fromX;
    const dy = toY - fromY;
    const len = Math.hypot(dx, dy);
    if (!Number.isFinite(len) || len < 1) return null;

    const ux = dx / len;
    const uy = dy / len;
    const headLen = 10 * scale;
    const headHalfW = 4.5 * scale;

    const baseX = toX - ux * headLen;
    const baseY = toY - uy * headLen;
    const leftX = baseX - uy * headHalfW;
    const leftY = baseY + ux * headHalfW;
    const rightX = baseX + uy * headHalfW;
    const rightY = baseY - ux * headHalfW;

    const head = targetChart.renderer.path([
      'M', toX, toY,
      'L', leftX, leftY,
      'L', rightX, rightY,
      'Z'
    ]).attr({
      fill: color,
      zIndex
    }).add();

    return this._clipToPlot(head, targetChart);
  }

  /**
   * Ajoute un tracé transparent large pour faciliter le clic sur une ligne fine.
   */
  _addLineHitArea(pathArr, annotation, targetChart) {
    if (!targetChart || targetChart.renderer?.forExport) return null;
    const hitEl = targetChart.renderer.path(pathArr)
      .attr({
        stroke: 'rgba(0, 0, 0, 0.001)',
        'stroke-width': 12,
        zIndex: 7,
        cursor: 'pointer'
      })
      .add();
    this._clipToPlot(hitEl, targetChart);
    this._attachSelectHandler(hitEl, annotation);
    return hitEl;
  }

  /**
   * Attache le clic de sélection sur un élément SVG d'annotation (hors export).
   */
  _attachSelectHandler(svgEl, annotation) {
    const domEl = svgEl?.element;
    if (!domEl || typeof domEl.addEventListener !== 'function' || !annotation?.id) return;

    domEl.style.cursor = 'pointer';
    domEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (this.grapher.crosshairMode !== null) return;
      e.stopPropagation();
      e.preventDefault();

      const pos = this.grapher.chart?.pointer?.getChartPosition?.();
      const anchorPixels = pos
        ? { x: (e.pageX ?? e.clientX) - pos.left, y: (e.pageY ?? e.clientY) - pos.top }
        : null;
      this.selectAnnotation(annotation.id, anchorPixels);
    });
  }

  /**
   * Attache les interactions (déplacement par glisser-déposer, sélection, double-clic édition)
   * sur une annotation textuelle ou sa poignée d'ancre.
   * @param {object} svgEl
   * @param {object} annotation
   * @param {'box'|'anchor'} part
   */
  _attachTextInteractionHandlers(svgEl, annotation, part = 'box') {
    const domEl = svgEl?.element;
    if (!domEl || typeof domEl.addEventListener !== 'function' || !annotation?.id) return;

    const g = this.grapher;
    domEl.style.cursor = part === 'anchor' ? 'grab' : 'move';

    domEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (g.crosshairMode !== null && g.crosshairMode !== 'text') return;

      e.stopPropagation();
      e.preventDefault();

      if (part === 'box' && e.detail === 2) {
        const chart = g.chart;
        const px = chart?.xAxis?.[0]?.toPixels?.(annotation.x);
        const py = chart?.yAxis?.[0]?.toPixels?.(annotation.y);
        g.openTextAnnotationEditor({ annotation, pixelX: px, pixelY: py });
        return;
      }

      const chart = g.chart;
      const pos = chart?.pointer?.getChartPosition?.();
      if (!pos || !chart?.xAxis?.[0] || !chart?.yAxis?.[0]) return;

      const startClientX = e.clientX;
      const startClientY = e.clientY;
      const startPageX = e.pageX ?? e.clientX;
      const startPageY = e.pageY ?? e.clientY;
      const startChartX = startPageX - pos.left;
      const startChartY = startPageY - pos.top;

      const origX = part === 'anchor' ? annotation.anchor?.x : annotation.x;
      const origY = part === 'anchor' ? annotation.anchor?.y : annotation.y;
      if (!Number.isFinite(origX) || !Number.isFinite(origY)) return;

      const origPxX = chart.xAxis[0].toPixels(origX);
      const origPxY = chart.yAxis[0].toPixels(origY);
      const offsetX = origPxX - startChartX;
      const offsetY = origPxY - startChartY;

      let moved = false;

      const onMove = (moveEvent) => {
        const dx = moveEvent.clientX - startClientX;
        const dy = moveEvent.clientY - startClientY;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        moved = true;

        g._getAnnotationUI?.().hideActionBar?.();

        const movePos = chart.pointer.getChartPosition();
        const rawChartX = (moveEvent.pageX ?? moveEvent.clientX) - movePos.left + offsetX;
        const rawChartY = (moveEvent.pageY ?? moveEvent.clientY) - movePos.top + offsetY;
        const clamped = this._clampToPlotBox(rawChartX, rawChartY, chart);

        const nextX = chart.xAxis[0].toValue(clamped.chartX);
        const nextY = chart.yAxis[0].toValue(clamped.chartY);
        if (!Number.isFinite(nextX) || !Number.isFinite(nextY)) return;

        if (part === 'anchor' && annotation.anchor) {
          annotation.anchor.x = nextX;
          annotation.anchor.y = nextY;
        } else {
          annotation.x = nextX;
          annotation.y = nextY;
        }
        this.drawAnnotations(chart);
      };

      const onUp = (upEvent) => {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);

        if (!moved && part === 'box') {
          const upPos = chart.pointer.getChartPosition();
          const anchorPixels = {
            x: (upEvent.pageX ?? upEvent.clientX) - upPos.left,
            y: (upEvent.pageY ?? upEvent.clientY) - upPos.top
          };
          this.selectAnnotation(annotation.id, anchorPixels);
        } else if (moved && g.selectedAnnotationId === annotation.id) {
          g._getAnnotationUI?.().showActionBar?.(annotation);
        }
      };

      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });
  }

  /**
   * Dessine une croix et ses labels en respectant le style original.
   */
  _drawStyledCrosshair(pixelX, pixelY, valueX, valueY, targetChart = this.grapher.chart) {
    const chart = targetChart;
    const renderer = chart.renderer;
    const significantDigits = this.grapher.data?.settings?.significantDigits ?? 4;
    const { plotLeft, plotTop, plotWidth, plotHeight } = chart;

    const elements = {};

    // Lignes
    elements.xLine = renderer.path(['M', pixelX, plotTop, 'L', pixelX, plotTop + plotHeight])
      .attr({ 'stroke-width': 1, stroke: '#555555', dashstyle: 'Dash', zIndex: 5 }).add();
    elements.yLine = renderer.path(['M', plotLeft, pixelY, 'L', plotLeft + plotWidth, pixelY])
      .attr({ 'stroke-width': 1, stroke: '#555555', dashstyle: 'Dash', zIndex: 5 }).add();

    // Labels avec le style d'origine
    const labelAttr = { fill: 'white', stroke: '#dbdbdb', 'stroke-width': 1, r: 6, padding: 8, zIndex: 6 };
    const labelCss = { color: 'black', fontSize: '14px' };

    elements.xLabel = renderer.label(formatNumber(valueX, significantDigits), 0, 0, 'callout').attr(labelAttr).css(labelCss).add();
    const xLabelBBox = elements.xLabel.getBBox();
    elements.xLabel.translate(pixelX - xLabelBBox.width / 2, plotTop + plotHeight - xLabelBBox.height - 5);

    elements.yLabel = renderer.label(formatNumber(valueY, significantDigits), 0, 0, 'callout').attr(labelAttr).css(labelCss).add();
    const yLabelBBox = elements.yLabel.getBBox();
    elements.yLabel.translate(plotLeft + 5, pixelY - yLabelBBox.height / 2);

    return elements;
  }

  /**
   * Dessine un simple point stylisé pour les extrémités des segments.
   */
  _drawEndpoint(pixelX, pixelY, targetChart = this.grapher.chart) {
    const chart = targetChart;
    const renderer = chart.renderer;

    const circle = renderer.circle(pixelX, pixelY, 4)
      .attr({
        fill: 'rgba(220, 53, 69, 0.9)',
        stroke: 'white',
        'stroke-width': 1,
        zIndex: 5
      }).add();

    return [circle];
  }

  _isInsidePlotBox(chartX, chartY, chart = this.grapher.chart) {
    if (!chart || !Number.isFinite(chartX) || !Number.isFinite(chartY)) return false;
    const { plotLeft, plotTop, plotWidth, plotHeight } = chart;
    if (![plotLeft, plotTop, plotWidth, plotHeight].every(Number.isFinite)) return false;
    return chartX >= plotLeft && chartX <= plotLeft + plotWidth &&
           chartY >= plotTop && chartY <= plotTop + plotHeight;
  }

  _clampToPlotBox(chartX, chartY, chart = this.grapher.chart) {
    if (!chart) return { chartX, chartY };
    const { plotLeft, plotTop, plotWidth, plotHeight } = chart;
    return {
      chartX: Math.max(plotLeft, Math.min(plotLeft + plotWidth, chartX)),
      chartY: Math.max(plotTop, Math.min(plotTop + plotHeight, chartY))
    };
  }

  _getPlotClipRect(targetChart = this.grapher.chart) {
    if (!targetChart?.renderer || typeof targetChart.renderer.clipRect !== 'function') {
      return null;
    }
    const { plotLeft, plotTop, plotWidth, plotHeight } = targetChart;
    if (![plotLeft, plotTop, plotWidth, plotHeight].every(Number.isFinite) || plotWidth <= 0 || plotHeight <= 0) {
      return null;
    }
    if (!targetChart._annotationsClipRect || targetChart._annotationsClipRect.destroyed) {
      targetChart._annotationsClipRect = targetChart.renderer.clipRect(plotLeft, plotTop, plotWidth, plotHeight);
    } else {
      targetChart._annotationsClipRect.attr({ x: plotLeft, y: plotTop, width: plotWidth, height: plotHeight });
    }
    return targetChart._annotationsClipRect;
  }

  _clipToPlot(element, targetChart = this.grapher.chart) {
    if (!element || typeof element.clip !== 'function') return element;
    const clipRect = this._getPlotClipRect(targetChart);
    if (clipRect) {
      element.clip(clipRect);
    }
    return element;
  }

  _getAxisDataBounds(chart = this.grapher.chart) {
    const xExt = chart?.xAxis?.[0]?.getExtremes?.();
    const yExt = chart?.yAxis?.[0]?.getExtremes?.();
    if (!xExt || !yExt) return null;
    const { min: xMin, max: xMax } = xExt;
    const { min: yMin, max: yMax } = yExt;
    if (![xMin, xMax, yMin, yMax].every(Number.isFinite) || xMin >= xMax || yMin >= yMax) {
      return null;
    }
    return { xMin, xMax, yMin, yMax };
  }

  _isDataPointInBounds(pt, bounds) {
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return false;
    if (!bounds) return true;
    return pt.x >= bounds.xMin && pt.x <= bounds.xMax &&
           pt.y >= bounds.yMin && pt.y <= bounds.yMax;
  }

  _clipLineToAxisBounds(x1, y1, x2, y2, bounds) {
    if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
    if (!bounds) return { x1, y1, x2, y2 };

    const { xMin, xMax, yMin, yMax } = bounds;
    const dx = x2 - x1;
    const dy = y2 - y1;
    let t0 = 0;
    let t1 = 1;

    const checks = [
      [-dx, x1 - xMin],
      [dx, xMax - x1],
      [-dy, y1 - yMin],
      [dy, yMax - y1]
    ];

    for (const [p, q] of checks) {
      if (p === 0) {
        if (q < 0) return null;
      } else {
        const r = q / p;
        if (p < 0) {
          if (r > t1) return null;
          if (r > t0) t0 = r;
        } else {
          if (r < t0) return null;
          if (r < t1) t1 = r;
        }
      }
    }

    return {
      x1: x1 + t0 * dx,
      y1: y1 + t0 * dy,
      x2: x1 + t1 * dx,
      y2: y1 + t1 * dy
    };
  }

  _clipInfiniteLineToAxisBounds(px, py, slope, bounds) {
    if (![px, py, slope].every(Number.isFinite) || !bounds) return null;
    const { xMin, xMax, yMin, yMax } = bounds;

    if (slope === 0) {
      if (py < yMin || py > yMax) return null;
      return { x1: xMin, y1: py, x2: xMax, y2: py };
    }

    const xAtYMin = px + (yMin - py) / slope;
    const xAtYMax = px + (yMax - py) / slope;
    const xLow = Math.max(xMin, Math.min(xAtYMin, xAtYMax));
    const xHigh = Math.min(xMax, Math.max(xAtYMin, xAtYMax));

    if (xLow > xHigh) return null;

    const yLow = Math.max(yMin, Math.min(yMax, py + slope * (xLow - px)));
    const yHigh = Math.max(yMin, Math.min(yMax, py + slope * (xHigh - px)));

    return { x1: xLow, y1: yLow, x2: xHigh, y2: yHigh };
  }

  _drawSlopeLabel(pixelX, pixelY, slope, targetChart = this.grapher.chart) {
    const significantDigits = this.grapher.data?.settings?.significantDigits ?? 4;
    const exportScale = targetChart.renderer?.forExport ? (targetChart.options?.chart?.exportTextScale || 1) : 1;
    const slopeText = `pente = ${formatNumber(slope, significantDigits)}`;
    const slopeLabel = targetChart.renderer.label(slopeText, 0, 0, 'callout')
      .attr({ fill: 'white', stroke: '#dbdbdb', 'stroke-width': 1, r: 6, padding: Math.round(8 * exportScale), zIndex: 6 })
      .css({ color: 'black', fontSize: `${Math.round(14 * exportScale)}px` })
      .add();

    const labelBBox = slopeLabel.getBBox();
    let labelX = pixelX + 15 > targetChart.plotWidth + targetChart.plotLeft - labelBBox.width
      ? pixelX - 15 - labelBBox.width
      : pixelX + 15;
    let labelY = slope > 0 ? pixelY + 15 : pixelY - 15 - labelBBox.height;

    if (labelY < targetChart.plotTop) {
      labelY = pixelY + 15;
    }
    if (labelY + labelBBox.height > targetChart.plotTop + targetChart.plotHeight) {
      labelY = pixelY - 15 - labelBBox.height;
    }

    labelX = Math.max(targetChart.plotLeft, Math.min(labelX, targetChart.plotLeft + targetChart.plotWidth - labelBBox.width));
    labelY = Math.max(targetChart.plotTop, Math.min(labelY, targetChart.plotTop + targetChart.plotHeight - labelBBox.height));

    slopeLabel.translate(labelX, labelY);
    return slopeLabel;
  }

  /**
   * Calcule le point de sortie d'une flèche depuis le bord d'une boîte centrée en (cx, cy).
   */
  _getBoxExitPoint(cx, cy, halfW, halfH, targetX, targetY) {
    const dx = targetX - cx;
    const dy = targetY - cy;
    const padW = halfW + 4;
    const padH = halfH + 4;
    if (Math.abs(dx) <= padW && Math.abs(dy) <= padH) return null;
    const scale = 1 / Math.max(
      padW > 0 ? Math.abs(dx) / padW : 0,
      padH > 0 ? Math.abs(dy) / padH : 0
    );
    return { x: cx + dx * scale, y: cy + dy * scale };
  }

  /**
   * Dessine toutes les annotations stockées dans grapher.data.annotations.
   */
  drawAnnotations(targetChart = this.grapher.chart) {
    if (!targetChart || !targetChart.renderer) {
      return;
    }
    const g = this.grapher;
    const chart = targetChart;
    const xAxis = chart.xAxis[0];
    const yAxis = chart.yAxis[0];
    const significantDigits = g.data?.settings?.significantDigits ?? 4;
    const bounds = this._getAxisDataBounds(chart);
    const isExport = Boolean(targetChart.renderer?.forExport);
    const exportScale = isExport ? (targetChart.options?.chart?.exportTextScale || 1) : 1;

    // Supprimer les anciennes annotations sur ce graphique s’il y en a
    if (Array.isArray(targetChart.renderedAnnotations)) {
      targetChart.renderedAnnotations.forEach(rendered => {
        if (Array.isArray(rendered)) {
          rendered.forEach(el => el?.destroy?.());
        } else if (typeof rendered === 'object' && rendered !== null) {
          Object.values(rendered).forEach(el => el?.destroy?.());
        }
      });
    }
    targetChart.renderedAnnotations = [];

    if (targetChart === g.chart) {
      g.renderedAnnotations = targetChart.renderedAnnotations;
    }

    // Dessiner chaque annotation
    g.data.annotations.forEach(annotation => {
      if (annotation.xCurve && g.currentXCurve && annotation.xCurve !== g.currentXCurve) {
        return;
      }

      const isSelected = !isExport && Boolean(annotation.id) && annotation.id === g.selectedAnnotationId;

      if (annotation.type === 'point') {
        const pixelX = xAxis.toPixels(annotation.x);
        const pixelY = yAxis.toPixels(annotation.y);

        if (this._isInsidePlotBox(pixelX, pixelY, chart)) {
          const renderedCrosshair = this._drawStyledCrosshair(pixelX, pixelY, annotation.x, annotation.y, targetChart);
          if (isSelected) {
            renderedCrosshair.xLine?.attr?.({ stroke: SELECTED_STROKE_COLOR, 'stroke-width': 2 });
            renderedCrosshair.yLine?.attr?.({ stroke: SELECTED_STROKE_COLOR, 'stroke-width': 2 });
            renderedCrosshair.xLabel?.attr?.({ stroke: SELECTED_STROKE_COLOR, 'stroke-width': 2 });
            renderedCrosshair.yLabel?.attr?.({ stroke: SELECTED_STROKE_COLOR, 'stroke-width': 2 });
          }
          if (!isExport) {
            this._attachSelectHandler(renderedCrosshair.xLabel, annotation);
            this._attachSelectHandler(renderedCrosshair.yLabel, annotation);
            if (renderedCrosshair.xLine?.element) {
              renderedCrosshair.xHit = this._addLineHitArea(
                ['M', pixelX, chart.plotTop, 'L', pixelX, chart.plotTop + chart.plotHeight],
                annotation,
                targetChart
              );
              renderedCrosshair.yHit = this._addLineHitArea(
                ['M', chart.plotLeft, pixelY, 'L', chart.plotLeft + chart.plotWidth, pixelY],
                annotation,
                targetChart
              );
            }
          }
          targetChart.renderedAnnotations.push(renderedCrosshair);
        }
      } else if (annotation.type === 'segment') {
        const [p1, p2] = annotation.points;
        const [pixelX1, pixelY1] = [xAxis.toPixels(p1.x), yAxis.toPixels(p1.y)];
        const [pixelX2, pixelY2] = [xAxis.toPixels(p2.x), yAxis.toPixels(p2.y)];

        const segmentElements = [];

        const clippedSeg = this._clipLineToAxisBounds(p1.x, p1.y, p2.x, p2.y, bounds);
        if (clippedSeg) {
          const segPath = [
            'M', xAxis.toPixels(clippedSeg.x1), yAxis.toPixels(clippedSeg.y1),
            'L', xAxis.toPixels(clippedSeg.x2), yAxis.toPixels(clippedSeg.y2)
          ];
          const mainLine = chart.renderer.path(segPath)
            .attr({
              'stroke-width': isSelected ? 3 : 2,
              stroke: isSelected ? SELECTED_STROKE_COLOR : 'rgba(220, 53, 69, 0.9)',
              zIndex: 4
            }).add();
          segmentElements.push(this._clipToPlot(mainLine, targetChart));
          if (!isExport && mainLine?.element) {
            const hit = this._addLineHitArea(segPath, annotation, targetChart);
            if (hit) segmentElements.push(hit);
          }
        }

        if (this._isDataPointInBounds(p1, bounds)) {
          const ep1 = this._drawEndpoint(pixelX1, pixelY1, targetChart);
          ep1.forEach(el => {
            this._clipToPlot(el, targetChart);
            if (!isExport) this._attachSelectHandler(el, annotation);
          });
          segmentElements.push(...ep1);
        }
        if (this._isDataPointInBounds(p2, bounds)) {
          const ep2 = this._drawEndpoint(pixelX2, pixelY2, targetChart);
          ep2.forEach(el => {
            this._clipToPlot(el, targetChart);
            if (!isExport) this._attachSelectHandler(el, annotation);
          });
          segmentElements.push(...ep2);
        }

        const deltaLineAttr = { 'stroke-width': 1, stroke: 'rgba(0, 123, 255, 0.8)', 'stroke-dasharray': '4,4', zIndex: 3 };
        const clippedDeltaX = this._clipLineToAxisBounds(p1.x, p1.y, p2.x, p1.y, bounds);
        if (clippedDeltaX) {
          const dxLine = chart.renderer.path([
            'M', xAxis.toPixels(clippedDeltaX.x1), yAxis.toPixels(clippedDeltaX.y1),
            'L', xAxis.toPixels(clippedDeltaX.x2), yAxis.toPixels(clippedDeltaX.y2)
          ]).attr(deltaLineAttr).add();
          segmentElements.push(this._clipToPlot(dxLine, targetChart));
        }

        const clippedDeltaY = this._clipLineToAxisBounds(p2.x, p1.y, p2.x, p2.y, bounds);
        if (clippedDeltaY) {
          const dyLine = chart.renderer.path([
            'M', xAxis.toPixels(clippedDeltaY.x1), yAxis.toPixels(clippedDeltaY.y1),
            'L', xAxis.toPixels(clippedDeltaY.x2), yAxis.toPixels(clippedDeltaY.y2)
          ]).attr(deltaLineAttr).add();
          segmentElements.push(this._clipToPlot(dyLine, targetChart));
        }

        const xCurveObj = g.data.getCurveByTitle(g.currentXCurve);
        const firstYSeries = chart.series.find(s => s.visible && s.yAxis?.index === 0);
        const exportLabels = targetChart.renderer?.forExport ? targetChart.options?.chart?.exportCurveLabels : null;
        const xOverride = exportLabels && g.currentXCurve ? exportLabels[g.currentXCurve] : null;
        const segSeriesName = annotation.seriesName || null;
        const yOverride = exportLabels && segSeriesName ? exportLabels[segSeriesName] : null;

        const resolvedXUnit = formatUnit((xOverride && typeof xOverride.unit === 'string') ? xOverride.unit : (xCurveObj?.unit || ''));
        const xUnit = resolvedXUnit ? ` ${resolvedXUnit}` : '';
        const rawYUnit = formatUnit((yOverride && typeof yOverride.unit === 'string')
          ? yOverride.unit
          : (annotation.yUnit !== undefined
              ? annotation.yUnit
              : (firstYSeries?.userOptions?.unit || '')));
        const yUnit = rawYUnit ? ` ${rawYUnit}` : '';

        const labelAttr = {
          fill: 'rgba(255, 255, 255, 0.85)',
          stroke: isSelected ? SELECTED_STROKE_COLOR : '#dbdbdb',
          'stroke-width': isSelected ? 2 : 1,
          r: 4,
          padding: Math.round(5 * exportScale),
          zIndex: 6
        };
        const labelCss = { color: 'black', fontSize: `${Math.round(12 * exportScale)}px` };

        if (clippedDeltaX) {
          const dxText = `Δx = ${formatNumber(p2.x - p1.x, significantDigits)}${xUnit}`;
          const dxLabel = chart.renderer.label(dxText, 0, 0).attr(labelAttr).css(labelCss).add();
          const dxBBox = dxLabel.getBBox();
          const midPixX = (xAxis.toPixels(clippedDeltaX.x1) + xAxis.toPixels(clippedDeltaX.x2)) / 2;
          let dxLabelX = midPixX - dxBBox.width / 2;
          let dxLabelY = pixelY1 - (pixelY1 > pixelY2 ? 5 : dxBBox.height + 5);
          if (Number.isFinite(chart.plotLeft) && Number.isFinite(chart.plotWidth)) {
            dxLabelX = Math.max(chart.plotLeft, Math.min(dxLabelX, chart.plotLeft + chart.plotWidth - dxBBox.width));
          }
          if (Number.isFinite(chart.plotTop) && Number.isFinite(chart.plotHeight)) {
            dxLabelY = Math.max(chart.plotTop, Math.min(dxLabelY, chart.plotTop + chart.plotHeight - dxBBox.height));
          }
          dxLabel.translate(dxLabelX, dxLabelY);
          if (!isExport) this._attachSelectHandler(dxLabel, annotation);
          segmentElements.push(dxLabel);
        }

        if (clippedDeltaY) {
          const dyText = `Δy = ${formatNumber(p2.y - p1.y, significantDigits)}${yUnit}`;
          const dyLabel = chart.renderer.label(dyText, 0, 0).attr(labelAttr).css(labelCss).add();
          const dyBBox = dyLabel.getBBox();
          const midPixY = (yAxis.toPixels(clippedDeltaY.y1) + yAxis.toPixels(clippedDeltaY.y2)) / 2;
          let dyLabelX = pixelX2 + (pixelX2 > pixelX1 ? 5 : -dyBBox.width - 5);
          let dyLabelY = midPixY - dyBBox.height / 2;
          if (Number.isFinite(chart.plotLeft) && Number.isFinite(chart.plotWidth)) {
            dyLabelX = Math.max(chart.plotLeft, Math.min(dyLabelX, chart.plotLeft + chart.plotWidth - dyBBox.width));
          }
          if (Number.isFinite(chart.plotTop) && Number.isFinite(chart.plotHeight)) {
            dyLabelY = Math.max(chart.plotTop, Math.min(dyLabelY, chart.plotTop + chart.plotHeight - dyBBox.height));
          }
          dyLabel.translate(dyLabelX, dyLabelY);
          if (!isExport) this._attachSelectHandler(dyLabel, annotation);
          segmentElements.push(dyLabel);
        }

        if (segmentElements.length > 0) {
          targetChart.renderedAnnotations.push(segmentElements);
        }
      } else if (annotation.type === 'tangent') {
        const { point, slope } = annotation;
        if (!Number.isFinite(slope)) return;
        const pixelX = xAxis.toPixels(point.x);
        const pixelY = yAxis.toPixels(point.y);

        const renderedTangent = {};
        const pointVisible = this._isDataPointInBounds(point, bounds) && this._isInsidePlotBox(pixelX, pixelY, chart);

        if (pointVisible) {
          Object.assign(renderedTangent, this._drawStyledCrosshair(pixelX, pixelY, point.x, point.y, targetChart));
          if (isSelected) {
            renderedTangent.xLabel?.attr?.({ stroke: SELECTED_STROKE_COLOR, 'stroke-width': 2 });
            renderedTangent.yLabel?.attr?.({ stroke: SELECTED_STROKE_COLOR, 'stroke-width': 2 });
          }
          if (!isExport) {
            this._attachSelectHandler(renderedTangent.xLabel, annotation);
            this._attachSelectHandler(renderedTangent.yLabel, annotation);
          }
        }

        const clippedTangent = this._clipInfiniteLineToAxisBounds(point.x, point.y, slope, bounds);
        if (clippedTangent) {
          const p1 = { x: xAxis.toPixels(clippedTangent.x1), y: yAxis.toPixels(clippedTangent.y1) };
          const p2 = { x: xAxis.toPixels(clippedTangent.x2), y: yAxis.toPixels(clippedTangent.y2) };
          const tanPath = ['M', p1.x, p1.y, 'L', p2.x, p2.y];
          renderedTangent.tangentLine = this._clipToPlot(
            chart.renderer.path(tanPath)
              .attr({
                'stroke-width': isSelected ? 3 : 2,
                stroke: isSelected ? SELECTED_STROKE_COLOR : 'rgba(0, 200, 100, 0.8)',
                zIndex: 4
              }).add(),
            targetChart
          );
          if (!isExport && renderedTangent.tangentLine?.element) {
            renderedTangent.tangentHit = this._addLineHitArea(tanPath, annotation, targetChart);
          }
        }

        if (pointVisible) {
          renderedTangent.slopeLabel = this._drawSlopeLabel(pixelX, pixelY, slope, targetChart);
          if (isSelected) {
            renderedTangent.slopeLabel?.attr?.({ stroke: SELECTED_STROKE_COLOR, 'stroke-width': 2 });
          }
          if (!isExport) {
            this._attachSelectHandler(renderedTangent.slopeLabel, annotation);
          }
        }

        if (Object.keys(renderedTangent).length > 0) {
          targetChart.renderedAnnotations.push(renderedTangent);
        }
      } else if (annotation.type === 'tangent-method') {
        const { point1, point2, slope, seriesName } = annotation;
        if (!Number.isFinite(slope)) return;
        const pixelX1 = xAxis.toPixels(point1.x);
        const pixelY1 = yAxis.toPixels(point1.y);
        const pixelX2 = xAxis.toPixels(point2.x);
        const pixelY2 = yAxis.toPixels(point2.y);

        const renderedTangentMethod = {};

        if (this._isDataPointInBounds(point1, bounds)) {
          renderedTangentMethod.pt1 = this._clipToPlot(this._drawEndpoint(pixelX1, pixelY1, targetChart)[0], targetChart);
          if (!isExport) this._attachSelectHandler(renderedTangentMethod.pt1, annotation);
        }
        if (this._isDataPointInBounds(point2, bounds)) {
          renderedTangentMethod.pt2 = this._clipToPlot(this._drawEndpoint(pixelX2, pixelY2, targetChart)[0], targetChart);
          if (!isExport) this._attachSelectHandler(renderedTangentMethod.pt2, annotation);
        }

        const drawLine = (p, color, dashStyle = 'Solid', hitKey = null) => {
          const clipped = this._clipInfiniteLineToAxisBounds(p.x, p.y, slope, bounds);
          if (!clipped) return null;
          const pMin = { x: xAxis.toPixels(clipped.x1), y: yAxis.toPixels(clipped.y1) };
          const pMax = { x: xAxis.toPixels(clipped.x2), y: yAxis.toPixels(clipped.y2) };
          const linePath = ['M', pMin.x, pMin.y, 'L', pMax.x, pMax.y];
          const lineEl = this._clipToPlot(
            chart.renderer.path(linePath)
              .attr({
                'stroke-width': isSelected ? 3 : 2,
                stroke: isSelected ? SELECTED_STROKE_COLOR : color,
                dashstyle: dashStyle,
                zIndex: 4
              }).add(),
            targetChart
          );
          if (!isExport && hitKey && lineEl?.element) {
            renderedTangentMethod[hitKey] = this._addLineHitArea(linePath, annotation, targetChart);
          }
          return lineEl;
        };

        const line1 = drawLine(point1, 'rgba(0, 200, 100, 0.8)', 'Solid', 'line1Hit');
        if (line1) renderedTangentMethod.line1 = line1;
        const line2 = drawLine(point2, 'rgba(0, 200, 100, 0.8)', 'Solid', 'line2Hit');
        if (line2) renderedTangentMethod.line2 = line2;

        const b1 = point1.y - slope * point1.x;
        const b2 = point2.y - slope * point2.x;
        const bMed = (b1 + b2) / 2;
        const pMed = { x: 0, y: bMed };
        const medianLine = drawLine(pMed, 'rgba(0, 200, 100, 0.5)', 'Dash', 'medianHit');
        if (medianLine) renderedTangentMethod.medianLine = medianLine;

        const series = chart.series.find(s => s.name === seriesName);
        if (series) {
          const data = series.options.data;
          const isArrayData = Array.isArray(data[0]);
          const getPt = (p) => isArrayData ? { x: p[0], y: p[1] } : { x: p.x, y: p.y };
          let eqPoint = null;

          const minSearchX = Math.min(point1.x, point2.x);
          const maxSearchX = Math.max(point1.x, point2.x);
          const xMid = (point1.x + point2.x) / 2;
          const candidates = [];

          for (let i = 0; i < data.length - 1; i++) {
            const pA = getPt(data[i]);
            const pB = getPt(data[i + 1]);

            if (Math.max(pA.x, pB.x) < minSearchX || Math.min(pA.x, pB.x) > maxSearchX) {
              continue;
            }
            if (pB.x === pA.x) {
              const xInt = pA.x;
              const yInt = slope * xInt + bMed;
              if (yInt >= Math.min(pA.y, pB.y) && yInt <= Math.max(pA.y, pB.y)) {
                candidates.push({
                  pt: { x: xInt, y: yInt },
                  absSlope: Infinity,
                  distToMid: Math.abs(xInt - xMid)
                });
              }
            } else {
              const mSeg = (pB.y - pA.y) / (pB.x - pA.x);
              if (mSeg !== slope) {
                const xInt = (pA.y - mSeg * pA.x - bMed) / (slope - mSeg);
                const segMinX = Math.min(pA.x, pB.x);
                const segMaxX = Math.max(pA.x, pB.x);
                if (xInt >= segMinX - 1e-9 && xInt <= segMaxX + 1e-9) {
                  const clampedX = Math.max(segMinX, Math.min(segMaxX, xInt));
                  const yInt = slope * clampedX + bMed;
                  candidates.push({
                    pt: { x: clampedX, y: yInt },
                    absSlope: Math.abs(mSeg),
                    distToMid: Math.abs(clampedX - xMid)
                  });
                }
              }
            }
          }

          if (candidates.length > 0) {
            candidates.sort((a, b) => {
              if (!Number.isFinite(b.absSlope) && Number.isFinite(a.absSlope)) return 1;
              if (!Number.isFinite(a.absSlope) && Number.isFinite(b.absSlope)) return -1;
              if (!Number.isFinite(a.absSlope) && !Number.isFinite(b.absSlope)) {
                return a.distToMid - b.distToMid;
              }
              const maxS = Math.max(a.absSlope, b.absSlope);
              if (maxS > 0 && Math.abs(a.absSlope - b.absSlope) / maxS > 0.25) {
                return b.absSlope - a.absSlope;
              }
              return a.distToMid - b.distToMid;
            });
            eqPoint = candidates[0].pt;
          }

          if (eqPoint && this._isDataPointInBounds(eqPoint, bounds)) {
            const pxEq = xAxis.toPixels(eqPoint.x);
            const pyEq = yAxis.toPixels(eqPoint.y);
            renderedTangentMethod.eqPoint = this._clipToPlot(
              chart.renderer.circle(pxEq, pyEq, 4)
                .attr({ fill: 'rgba(220, 53, 69, 0.9)', stroke: 'white', 'stroke-width': 1, zIndex: 6 }).add(),
              targetChart
            );

            const xCurveObj = g.data.getCurveByTitle(g.currentXCurve);
            const yCurveObj = g.data.getCurveByTitle(seriesName);

            const exportLabels = isExport ? targetChart.options?.chart?.exportCurveLabels : null;
            const xKey = xCurveObj?.title || g.currentXCurve || '';
            const yKey = yCurveObj?.title || seriesName || '';
            const xOverride = exportLabels && xKey ? exportLabels[xKey] : null;
            const yOverride = exportLabels && yKey ? exportLabels[yKey] : null;

            const eqSub = isExport
              ? '<tspan style="font-size: 0.72em; baseline-shift: sub;">eq</tspan>'
              : '<sub>eq</sub>';
            const xBaseName = escapeHtml((xOverride && xOverride.title) ? xOverride.title : (xKey || 'V'));
            const yBaseName = escapeHtml((yOverride && yOverride.title) ? yOverride.title : (yKey || 'pH'));
            const xLabelName = xBaseName + eqSub;
            const yLabelName = yBaseName + eqSub;

            const resolvedXUnit = escapeHtml(formatUnit((xOverride && typeof xOverride.unit === 'string') ? xOverride.unit : (xCurveObj?.unit || '')));
            const resolvedYUnit = escapeHtml(formatUnit((yOverride && typeof yOverride.unit === 'string')
              ? yOverride.unit
              : (yCurveObj?.unit || series?.userOptions?.unit || '')));
            const xUnit = resolvedXUnit ? ` ${resolvedXUnit}` : '';
            const yUnit = resolvedYUnit ? ` ${resolvedYUnit}` : '';

            const eqText = `<b>${xLabelName}</b> = ${formatNumber(eqPoint.x, significantDigits)}${xUnit}<br/><b>${yLabelName}</b> = ${formatNumber(eqPoint.y, significantDigits)}${yUnit}`;
            const eqLabel = chart.renderer.label(eqText, 0, 0, 'callout', null, null, !isExport)
              .attr({
                fill: 'rgba(255, 255, 255, 0.95)',
                stroke: isSelected ? SELECTED_STROKE_COLOR : '#dbdbdb',
                'stroke-width': isSelected ? 2 : 1,
                r: 6,
                padding: Math.round(8 * exportScale),
                zIndex: 6
              })
              .css({
                color: 'black',
                fontSize: `${Math.round(14 * exportScale)}px`
              }).add();

            const eqBBox = eqLabel.getBBox();
            let eqLabelX = pxEq + 12;
            if (eqLabelX + eqBBox.width > chart.plotLeft + chart.plotWidth) {
              eqLabelX = pxEq - 12 - eqBBox.width;
            }
            let eqLabelY = pyEq - 20;
            eqLabelX = Math.max(chart.plotLeft, Math.min(eqLabelX, chart.plotLeft + chart.plotWidth - eqBBox.width));
            eqLabelY = Math.max(chart.plotTop, Math.min(eqLabelY, chart.plotTop + chart.plotHeight - eqBBox.height));
            eqLabel.translate(eqLabelX, eqLabelY);

            if (!isExport) this._attachSelectHandler(eqLabel, annotation);
            renderedTangentMethod.eqLabel = eqLabel;
          }
        }

        if (Object.keys(renderedTangentMethod).length > 0) {
          targetChart.renderedAnnotations.push(renderedTangentMethod);
        }
      } else if (annotation.type === 'text') {
        if (!Number.isFinite(annotation.x) || !Number.isFinite(annotation.y)) return;
        const textContent = typeof annotation.text === 'string' ? annotation.text.trim() : '';
        if (!textContent) return;

        const style = normalizeTextAnnotationStyle(annotation.style);
        const boxVisible = this._isDataPointInBounds({ x: annotation.x, y: annotation.y }, bounds);
        const anchor = annotation.anchor && Number.isFinite(annotation.anchor.x) && Number.isFinite(annotation.anchor.y)
          ? annotation.anchor
          : null;

        const renderedText = {};
        let boxCenterX = xAxis.toPixels(annotation.x);
        let boxCenterY = yAxis.toPixels(annotation.y);
        let labelHalfW = 0;
        let labelHalfH = 0;

        if (boxVisible) {
          const svgText = formatTextAnnotationSVG(textContent);
          const labelAttr = style.boxed
            ? {
                fill: 'rgba(255, 255, 255, 0.94)',
                stroke: isSelected ? SELECTED_STROKE_COLOR : '#cbd5e1',
                'stroke-width': isSelected ? 2 : 1,
                r: 6,
                padding: Math.round(7 * exportScale),
                zIndex: 6
              }
            : {
                fill: isExport ? 'none' : 'rgba(255, 255, 255, 0.001)',
                stroke: isSelected ? SELECTED_STROKE_COLOR : 'none',
                'stroke-width': isSelected ? 1.5 : 0,
                dashstyle: isSelected ? 'Dash' : 'Solid',
                r: 4,
                padding: Math.round(4 * exportScale),
                zIndex: 6
              };

          const textLabel = chart.renderer.label(svgText, 0, 0, 'rect', null, null, false)
            .attr(labelAttr)
            .css({
              color: style.color,
              fontSize: `${Math.round(style.fontSize * exportScale)}px`,
              fontWeight: '500'
            })
            .add();

          const bbox = textLabel.getBBox();
          labelHalfW = bbox.width / 2;
          labelHalfH = bbox.height / 2;

          let labelX = boxCenterX - labelHalfW;
          let labelY = boxCenterY - labelHalfH;
          if (Number.isFinite(chart.plotLeft) && Number.isFinite(chart.plotWidth)) {
            labelX = Math.max(chart.plotLeft + 2, Math.min(labelX, chart.plotLeft + chart.plotWidth - bbox.width - 2));
          }
          if (Number.isFinite(chart.plotTop) && Number.isFinite(chart.plotHeight)) {
            labelY = Math.max(chart.plotTop + 2, Math.min(labelY, chart.plotTop + chart.plotHeight - bbox.height - 2));
          }
          textLabel.translate(labelX, labelY);
          boxCenterX = labelX + labelHalfW;
          boxCenterY = labelY + labelHalfH;

          if (!isExport) {
            this._attachTextInteractionHandlers(textLabel, annotation, 'box');
          }
          renderedText.label = textLabel;
        }

        if (anchor) {
          const clippedArrow = this._clipLineToAxisBounds(annotation.x, annotation.y, anchor.x, anchor.y, bounds);
          if (clippedArrow) {
            let startX = xAxis.toPixels(clippedArrow.x1);
            let startY = yAxis.toPixels(clippedArrow.y1);
            const endX = xAxis.toPixels(clippedArrow.x2);
            const endY = yAxis.toPixels(clippedArrow.y2);

            if (boxVisible && labelHalfW > 0 && labelHalfH > 0) {
              const exitPt = this._getBoxExitPoint(boxCenterX, boxCenterY, labelHalfW, labelHalfH, endX, endY);
              if (exitPt) {
                startX = exitPt.x;
                startY = exitPt.y;
              }
            }

            const arrowColor = isSelected ? SELECTED_STROKE_COLOR : style.color;
            const arrowPath = ['M', startX, startY, 'L', endX, endY];
            renderedText.arrowLine = this._clipToPlot(
              chart.renderer.path(arrowPath)
                .attr({
                  'stroke-width': (isSelected ? 2.2 : 1.6) * exportScale,
                  stroke: arrowColor,
                  zIndex: 5
                }).add(),
              targetChart
            );

            if (this._isDataPointInBounds(anchor, bounds)) {
              const head = this._drawArrowhead(startX, startY, endX, endY, arrowColor, exportScale, targetChart, 5);
              if (head) renderedText.arrowHead = head;

              if (!isExport && isSelected) {
                const handle = this._clipToPlot(
                  chart.renderer.circle(endX, endY, 5)
                    .attr({
                      fill: 'white',
                      stroke: SELECTED_STROKE_COLOR,
                      'stroke-width': 2,
                      zIndex: 8
                    }).add(),
                  targetChart
                );
                this._attachTextInteractionHandlers(handle, annotation, 'anchor');
                renderedText.anchorHandle = handle;
              }
            }
          }
        }

        if (Object.keys(renderedText).length > 0) {
          targetChart.renderedAnnotations.push(renderedText);
        }
      }
    });

    if (!isExport && targetChart === g.chart) {
      g._getAnnotationUI?.().refreshActionBarPosition?.();
    }
  }

  /**
   * Sélectionne une annotation par son identifiant et affiche la barre d'action flottante.
   * @param {string|null} annotationId
   * @param {{x: number, y: number}|null} [anchorPixels]
   */
  selectAnnotation(annotationId, anchorPixels = null) {
    const g = this.grapher;
    if (!annotationId) {
      this.deselectAnnotation();
      return;
    }
    const annotation = g.data?.annotations?.find(a => a.id === annotationId);
    if (!annotation) {
      this.deselectAnnotation();
      return;
    }

    // Désélectionner les points Highcharts pour éviter toute ambiguïté avec la touche Suppr
    if (typeof g.chart?.getSelectedPoints === 'function') {
      g.chart.getSelectedPoints().forEach(p => p.select?.(false));
    }

    g.selectedAnnotationId = annotationId;
    this.drawAnnotations(g.chart);
    g._getAnnotationUI?.().showActionBar?.(annotation, anchorPixels);
  }

  /**
   * Désélectionne l'annotation actuellement sélectionnée.
   */
  deselectAnnotation() {
    const g = this.grapher;
    const hadSelection = g.selectedAnnotationId !== null;
    g.selectedAnnotationId = null;
    g._getAnnotationUI?.().hideActionBar?.();
    if (hadSelection && g.chart) {
      this.drawAnnotations(g.chart);
    }
  }

  /**
   * Supprime une annotation individuelle par son identifiant.
   * @param {string} annotationId
   * @returns {boolean}
   */
  removeAnnotation(annotationId) {
    const g = this.grapher;
    if (!annotationId || !Array.isArray(g.data?.annotations)) return false;

    const beforeLen = g.data.annotations.length;
    g.data.annotations = g.data.annotations.filter(ann => ann.id !== annotationId);
    if (g.data.annotations.length === beforeLen) return false;

    if (g.selectedAnnotationId === annotationId) {
      g.selectedAnnotationId = null;
      g._getAnnotationUI?.().hideActionBar?.();
    }

    g.uiManager?.updateClearAnnotationsButtonVisibility?.();
    g.chart?.redraw?.();
    return true;
  }

  /**
   * Supprime toutes les annotations (données et affichage).
   */
  clearAllAnnotations() {
    this.grapher.data.annotations = [];
    this.grapher.selectedAnnotationId = null;
    this.grapher._getAnnotationUI?.().hideActionBar?.();
    this.grapher._getAnnotationUI?.().closeTextEditor?.(false);

    if (this.grapher.uiManager) {
      this.grapher.uiManager.updateClearAnnotationsButtonVisibility();
    }

    if (this.grapher.chart) {
      this.grapher.chart.redraw();
    }
  }
}
