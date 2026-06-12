class PlaylistContent {
  final String? playlistId;
  final String name;
  final bool loop;
  final List<PlaylistEntry> items;

  PlaylistContent({required this.playlistId, required this.name, required this.loop, required this.items});

  factory PlaylistContent.fromJson(Map<String, dynamic> json) => PlaylistContent(
        playlistId: json['playlist_id'] as String?,
        name: (json['name'] ?? '') as String,
        loop: (json['loop'] ?? true) as bool,
        items: ((json['items'] ?? []) as List).map((e) => PlaylistEntry.fromJson(e as Map<String, dynamic>)).toList(),
      );

  Map<String, dynamic> toJson() => {
        'playlist_id': playlistId,
        'name': name,
        'loop': loop,
        'items': items.map((e) => e.toJson()).toList(),
      };
}

class ZoneContent {
  final String id;
  final double x, y, width, height;
  final int zIndex;
  final bool loop;
  final List<PlaylistEntry> items;

  ZoneContent({
    required this.id,
    required this.x,
    required this.y,
    required this.width,
    required this.height,
    required this.zIndex,
    required this.loop,
    required this.items,
  });

  factory ZoneContent.fromJson(Map<String, dynamic> json) => ZoneContent(
        id: json['id'] as String,
        x: (json['x'] as num).toDouble(),
        y: (json['y'] as num).toDouble(),
        width: (json['width'] as num).toDouble(),
        height: (json['height'] as num).toDouble(),
        zIndex: (json['z_index'] as num?)?.toInt() ?? 0,
        loop: (json['loop'] as bool?) ?? true,
        items: ((json['items'] ?? []) as List)
            .map((e) => PlaylistEntry.fromJson(e as Map<String, dynamic>))
            .toList(),
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'x': x,
        'y': y,
        'width': width,
        'height': height,
        'z_index': zIndex,
        'loop': loop,
        'items': items.map((e) => e.toJson()).toList(),
      };
}

class PlaylistEntry {
  final String id;
  final String mediaId;
  final String type; // image | video
  final String url;
  final String mimeType;
  final double? duration;
  final String transition;
  final String checksum;

  PlaylistEntry({
    required this.id,
    required this.mediaId,
    required this.type,
    required this.url,
    required this.mimeType,
    required this.duration,
    required this.transition,
    required this.checksum,
  });

  factory PlaylistEntry.fromJson(Map<String, dynamic> json) => PlaylistEntry(
        id: json['id'] as String,
        mediaId: json['media_id'] as String,
        type: json['type'] as String,
        url: json['url'] as String,
        mimeType: (json['mime_type'] ?? '') as String,
        duration: (json['duration'] as num?)?.toDouble(),
        transition: (json['transition'] ?? 'fade') as String,
        checksum: (json['checksum'] ?? json['media_id']) as String,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'media_id': mediaId,
        'type': type,
        'url': url,
        'mime_type': mimeType,
        'duration': duration,
        'transition': transition,
        'checksum': checksum,
      };
}
