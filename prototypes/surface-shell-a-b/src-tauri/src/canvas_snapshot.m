#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>

void tafelraum_canvas_snapshot(void *peer, double x, double y, double width, double height, unsigned short port,
    void *context, void (*complete)(void *, const char *)) {
    WKWebView *view = (__bridge WKWebView *)peer;
    NSURL *origin = view.URL;
    NSRect rect = NSMakeRect(x, y, width, height);
    if (![origin.scheme isEqualToString:@"http"] || ![origin.host isEqualToString:@"127.0.0.1"]
        || origin.port.unsignedShortValue != port
        || !([origin.path isEqualToString:@"/"] || [origin.path isEqualToString:@"/index.html"])
        || !view.window || !view.window.isVisible || view.window.isMiniaturized
        || !NSContainsRect(view.bounds, rect)) {
        complete(context, NULL);
        return;
    }
    WKSnapshotConfiguration *configuration = [WKSnapshotConfiguration new];
    configuration.rect = rect;
    configuration.snapshotWidth = @(MIN(width, 1120.0 * width / MAX(width, height)));
    [view takeSnapshotWithConfiguration:configuration completionHandler:^(NSImage *image, NSError *error) {
        if (error || !image || ![view.URL isEqual:origin]) {
            complete(context, NULL);
            return;
        }
        NSBitmapImageRep *bitmap = [[NSBitmapImageRep alloc] initWithData:image.TIFFRepresentation];
        for (NSNumber *quality in @[@0.82, @0.64, @0.45]) {
            NSData *jpeg = [bitmap representationUsingType:NSBitmapImageFileTypeJPEG
                properties:@{NSImageCompressionFactor: quality}];
            if (jpeg.length > 0 && jpeg.length <= 165000) {
                NSString *encoded = [@"data:image/jpeg;base64," stringByAppendingString:
                    [jpeg base64EncodedStringWithOptions:0]];
                complete(context, encoded.UTF8String);
                return;
            }
        }
        complete(context, NULL);
    }];
}
