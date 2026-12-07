<script>
	import { onMount, onDestroy } from "svelte";
	import { Map } from "@onsvisual/svelte-maps";
	import maplibre from "maplibre-gl";

	// 底图样式：沿用现有 MapTiler 占位符地址。
	// 占位 key 无法通过 MapTiler 鉴权，加载失败时回退到本地内联样式，
	// 验收环境无需真实底图数据即可工作。
	const MAPTILER_STYLE =
		"https://api.maptiler.com/maps/streets/style.json?key=YOUR_MAPTILER_API_KEY_HERE";
	const FALLBACK_STYLE = {
		version: 8,
		sources: {},
		layers: [
			{
				id: "background",
				type: "background",
				paint: { "background-color": "#dfe8ec" }
			}
		]
	};

	// 兴趣点图层出现的缩放阈值：低缩放只显示面，高缩放面 + 点
	const POI_MIN_ZOOM = 10;

	const REGIONS_SOURCE = "regions-source";
	const POIS_SOURCE = "pois-source";
	const REGIONS_LAYER = "regions-fill";
	const REGIONS_OUTLINE_LAYER = "regions-outline";
	const POIS_LAYER = "pois-circle";
	const LAYER_IDS = [POIS_LAYER, REGIONS_OUTLINE_LAYER, REGIONS_LAYER]; // 逆移除顺序
	const SOURCE_IDS = [POIS_SOURCE, REGIONS_SOURCE];

	// 本地自造 GeoJSON 样例（围绕初始中心点）
	const regionsData = {
		type: "FeatureCollection",
		features: [
			{
				type: "Feature",
				properties: { name: "旧城区" },
				geometry: {
					type: "Polygon",
					coordinates: [[
						[16.58, 49.19], [16.64, 49.19], [16.64, 49.24],
						[16.58, 49.24], [16.58, 49.19]
					]]
				}
			},
			{
				type: "Feature",
				properties: { name: "湖滨区" },
				geometry: {
					type: "Polygon",
					coordinates: [[
						[16.65, 49.17], [16.72, 49.17], [16.72, 49.22],
						[16.65, 49.22], [16.65, 49.17]
					]]
				}
			}
		]
	};

	const poisData = {
		type: "FeatureCollection",
		features: [
			{ type: "Feature", properties: { name: "咖啡馆" }, geometry: { type: "Point", coordinates: [16.606, 49.215] } },
			{ type: "Feature", properties: { name: "博物馆" }, geometry: { type: "Point", coordinates: [16.621, 49.208] } },
			{ type: "Feature", properties: { name: "火车站" }, geometry: { type: "Point", coordinates: [16.635, 49.221] } },
			{ type: "Feature", properties: { name: "公园" },   geometry: { type: "Point", coordinates: [16.685, 49.195] } }
		]
	};

	// ---- 可观察的渲染状态 ----
	let map;
	let zoom = 0;
	let layersReady = false;
	let styleFailed = false;
	let style = MAPTILER_STYLE;

	$: visibleLayers = !layersReady
		? []
		: zoom >= POI_MIN_ZOOM
			? ["区域 (regions)", "兴趣点 (pois)"]
			: ["区域 (regions)"];

	let navControl;

	// 幂等添加数据源与图层：已存在则跳过，绝不重复添加
	function ensureThematicLayers() {
		if (!map || !map.isStyleLoaded()) return;

		if (!map.getSource(REGIONS_SOURCE)) {
			map.addSource(REGIONS_SOURCE, { type: "geojson", data: regionsData });
		}
		if (!map.getSource(POIS_SOURCE)) {
			map.addSource(POIS_SOURCE, { type: "geojson", data: poisData });
		}
		if (!map.getLayer(REGIONS_LAYER)) {
			map.addLayer({
				id: REGIONS_LAYER,
				type: "fill",
				source: REGIONS_SOURCE,
				paint: { "fill-color": "#4a90d9", "fill-opacity": 0.35 }
			});
		}
		if (!map.getLayer(REGIONS_OUTLINE_LAYER)) {
			map.addLayer({
				id: REGIONS_OUTLINE_LAYER,
				type: "line",
				source: REGIONS_SOURCE,
				paint: { "line-color": "#2c5f8a", "line-width": 2 }
			});
		}
		if (!map.getLayer(POIS_LAYER)) {
			map.addLayer({
				id: POIS_LAYER,
				type: "circle",
				source: POIS_SOURCE,
				paint: {
					"circle-radius": 7,
					"circle-color": "#e05252",
					"circle-stroke-color": "#ffffff",
					"circle-stroke-width": 2
				}
			});
		}

		layersReady = true;
		applyVisibility();
	}

	// 仅在目标状态与当前状态不一致时才写 layout 属性，避免缩放时闪烁/残留
	function setLayerVisibility(id, visible) {
		if (!map.getLayer(id)) return;
		const value = visible ? "visible" : "none";
		if (map.getLayoutProperty(id, "visibility") !== value) {
			map.setLayoutProperty(id, "visibility", value);
		}
	}

	function applyVisibility() {
		if (!map || !layersReady) return;
		const showPois = map.getZoom() >= POI_MIN_ZOOM;
		setLayerVisibility(REGIONS_LAYER, true);
		setLayerVisibility(REGIONS_OUTLINE_LAYER, true);
		setLayerVisibility(POIS_LAYER, showPois);
	}

	function handleZoom() {
		zoom = map.getZoom();
		applyVisibility();
	}

	function handleError(e) {
		// 占位 key 导致底图样式加载失败时，回退到本地内联样式
		if (!styleFailed && style === MAPTILER_STYLE) {
			styleFailed = true;
			style = FALLBACK_STYLE;
		}
	}

	onMount(() => {
		navControl = new maplibre.NavigationControl();
		map.addControl(navControl, "top-left");

		// 图层必须在 style 加载完成后添加；styledata 兜底样式切换/热更新后的重挂
		if (map.isStyleLoaded()) ensureThematicLayers();
		map.on("load", ensureThematicLayers);
		map.on("styledata", ensureThematicLayers);
		map.on("zoom", handleZoom);
		map.on("error", handleError);

		zoom = map.getZoom();

		// 暴露给验收脚本做缩放驱动与状态断言
		if (typeof window !== "undefined") window.__thematicMap = map;
	});

	onDestroy(() => {
		try {
			if (map) {
				map.off("zoom", handleZoom);
				map.off("styledata", ensureThematicLayers);
				map.off("load", ensureThematicLayers);
				map.off("error", handleError);
				if (navControl) map.removeControl(navControl);
				for (const id of LAYER_IDS) {
					if (map.getLayer(id)) map.removeLayer(id);
				}
				for (const id of SOURCE_IDS) {
					if (map.getSource(id)) map.removeSource(id);
				}
			}
		} catch (err) {
			// 地图可能已被移除，清理失败不阻塞销毁
		}
		layersReady = false;
		if (typeof window !== "undefined" && window.__thematicMap === map) {
			delete window.__thematicMap;
		}
	});
</script>

<main>
	<Map id="map"
		{style}
		location={{ lng: 16.62662018, lat: 49.2125578, zoom: 8 }}
		maxzoom={16}
		bind:map />

	<div class="hud">
		<div class="hud-row">缩放级别：{zoom.toFixed(2)}</div>
		<div class="hud-row">
			可见图层：{visibleLayers.length ? visibleLayers.join("、") : "（加载中…）"}
		</div>
		<div class="hud-row hud-hint">缩放 ≥ {POI_MIN_ZOOM} 时显示兴趣点</div>
	</div>
</main>

<style>
	main {
		width: 100%;
		height: 100vh;
		position: relative;
	}
	.hud {
		position: absolute;
		top: 10px;
		right: 10px;
		z-index: 10;
		background: rgba(255, 255, 255, 0.9);
		border-radius: 6px;
		padding: 10px 14px;
		font-family: sans-serif;
		font-size: 14px;
		line-height: 1.6;
		box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
		pointer-events: none;
	}
	.hud-hint {
		color: #777;
		font-size: 12px;
	}
</style>
