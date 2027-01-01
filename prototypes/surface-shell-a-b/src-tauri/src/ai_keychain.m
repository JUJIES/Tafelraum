#import <AppKit/AppKit.h>
#import <Security/Security.h>

// The service is selected by the compiled desktop channel, never by a webview.
static NSDictionary *item(uint8_t identity) {
    NSString *service;
    switch (identity) { // KeychainIdentity in teacher_ai.rs
        case 0: service = @"app.jujies.tafelraum.public.openai"; break;
        case 1: service = @"app.jujies.tafelraum.openai"; break;
        case 2: service = @"app.jujies.tafelraum.public.development.openai"; break;
        default: return nil;
    }
    return @{(__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
             (__bridge id)kSecAttrService: service,
             (__bridge id)kSecAttrAccount: @"personal-api-key",
             (__bridge id)kSecAttrSynchronizable: @NO};
}

static bool valid_key(NSData *data) {
    if (data.length < 19 || data.length > 512) return false;
    const unsigned char *bytes = data.bytes;
    if (memcmp(bytes, "sk-", 3)) return false;
    for (NSUInteger i = 3; i < data.length; i++) {
        unsigned char c = bytes[i];
        if (!(('a' <= c && c <= 'z') || ('A' <= c && c <= 'Z') ||
              ('0' <= c && c <= '9') || c == '-' || c == '_')) return false;
    }
    return true;
}

// Called exclusively from the private child-pipe worker after approval.
size_t teacher_ai_read(uint8_t identity, unsigned char *destination, size_t capacity) {
    @autoreleasepool {
        NSMutableDictionary *query = [item(identity) mutableCopy];
        if (!query) return 0;
        query[(__bridge id)kSecReturnData] = @YES;
        CFTypeRef value = NULL;
        if (SecItemCopyMatching((__bridge CFDictionaryRef)query, &value) != errSecSuccess) return 0;
        NSData *data = CFBridgingRelease(value);
        if (![data isKindOfClass:NSData.class] || !valid_key(data) || data.length > capacity) return 0;
        memcpy(destination, data.bytes, data.length);
        return data.length;
    }
}

// A test is explicit, uses only the typed value and never reads Keychain.
static NSMutableURLRequest *modelListRequest(NSString *value) {
    if (!valid_key([value dataUsingEncoding:NSUTF8StringEncoding])) return nil;
    NSURL *url = [NSURL URLWithString:@"https://api.openai.com/v1/models"];
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url];
    [request setValue:[@"Bearer " stringByAppendingString:value] forHTTPHeaderField:@"Authorization"];
    return request;
}

static NSString *checkMessage(NSInteger status, BOOL english) {
    switch (status) {
        case 200: return english ? @"Model list accessible. Speech access and credit were not checked."
                                 : @"Modellliste erreichbar. Sprachzugriff und Guthaben wurden nicht geprüft.";
        case 401: return english ? @"OpenAI rejected the key. Check your entry."
                                 : @"OpenAI hat den Schlüssel abgelehnt. Prüfe die Eingabe.";
        case 403: return english ? @"No access to the model list. Check project permissions."
                                 : @"Kein Zugriff auf die Modellliste. Prüfe die Projektberechtigungen.";
        case 429: return english ? @"OpenAI limited the request. Check usage and try later."
                                 : @"OpenAI hat die Anfrage begrenzt. Prüfe die Nutzung und versuche es später.";
        default: return english ? @"Could not verify access. Try again later."
                                : @"Zugriff konnte nicht geprüft werden. Versuche es später erneut.";
    }
}

@interface TRKeyCheck : NSObject <NSURLSessionTaskDelegate, NSTextFieldDelegate>
@property BOOL english;
@property (weak) NSSecureTextField *field;
@property (weak) NSTextField *result;
@property (weak) NSButton *button;
@property (strong) NSURLSessionDataTask *task;
@end

@implementation TRKeyCheck
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task
    willPerformHTTPRedirection:(NSHTTPURLResponse *)response
    newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *))completion {
    completion(nil);
}

- (void)controlTextDidChange:(NSNotification *)notification {
    [self.task cancel];
    self.task = nil;
    self.result.stringValue = @"";
    self.button.enabled = self.field.stringValue.length > 0;
}

- (NSURLSessionConfiguration *)configuration {
    NSURLSessionConfiguration *config = NSURLSessionConfiguration.ephemeralSessionConfiguration;
    config.timeoutIntervalForResource = 12;
    config.URLCache = nil;
    config.URLCredentialStorage = nil;
    config.HTTPCookieStorage = nil;
    return config;
}

- (void)check:(id)sender {
    NSMutableURLRequest *request = modelListRequest(self.field.stringValue);
    if (!request) {
        self.result.stringValue = self.english ? @"Check the OpenAI key format." : @"Prüfe das Format des OpenAI-Schlüssels.";
        return;
    }
    self.button.enabled = NO;
    self.result.stringValue = self.english ? @"Checking access…" : @"Zugriff wird geprüft …";
    NSURLSessionConfiguration *config = [self configuration];
    NSURLSession *session = [NSURLSession sessionWithConfiguration:config delegate:self delegateQueue:nil];
    self.task = [session dataTaskWithRequest:request];
    [self.task resume];
    [session finishTasksAndInvalidate];
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
    // NSAlert runs a modal event loop. Never display response bodies or error details.
    [self performSelectorOnMainThread:@selector(finish:) withObject:task waitUntilDone:NO
                                modes:@[NSModalPanelRunLoopMode, NSDefaultRunLoopMode]];
}

- (void)finish:(NSURLSessionTask *)task {
    if (task != self.task) return;
    NSHTTPURLResponse *response = (NSHTTPURLResponse *)task.response;
    self.result.stringValue = checkMessage(task.error ? 0 : response.statusCode, self.english);
    self.button.enabled = YES;
    self.task = nil;
}
@end

static TRKeyCheck *attachKeyCheck(NSAlert *dialog, NSSecureTextField *field, BOOL english) {
    TRKeyCheck *check = [TRKeyCheck new];
    check.english = english;
    check.field = field;
    field.delegate = check;
    NSView *view = [[NSView alloc] initWithFrame:NSMakeRect(0,0,360,182)];
    field.frame = NSMakeRect(0,156,360,26);
    [view addSubview:field];
    NSTextField *hint = [NSTextField wrappingLabelWithString:english
        ? @"OpenAI keys only. API use is billed separately from ChatGPT. Testing sends the entered key to OpenAI to request the model list. No lesson data is sent."
        : @"Nur OpenAI-Schlüssel. Die API wird getrennt von ChatGPT abgerechnet. Der Test sendet den eingegebenen Schlüssel an OpenAI, um die Modellliste abzurufen. Keine Unterrichtsdaten."];
    hint.frame = NSMakeRect(0,83,360,68);
    [view addSubview:hint];
    NSButton *button = [NSButton buttonWithTitle:english ? @"Test connection" : @"Verbindung testen"
                                         target:check action:@selector(check:)];
    [button sizeToFit];
    [button setFrameOrigin:NSMakePoint(0,49)];
    button.enabled = NO;
    [view addSubview:button];
    check.button = button;
    NSTextField *result = [NSTextField wrappingLabelWithString:@""];
    result.frame = NSMakeRect(0,0,360,45);
    [view addSubview:result];
    check.result = result;
    dialog.accessoryView = view;
    dialog.window.initialFirstResponder = field;
    return check;
}

// The field, presence and all actions stay inside AppKit. No command accepts
// a key, service, operation or response destination from JavaScript.
void teacher_ai_manage(uint8_t identity, bool english) {
    @autoreleasepool {
        NSDictionary *query = item(identity);
        if (!query) return;
        OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, NULL);
        bool configured = status == errSecSuccess;
        if (configured || status == errSecItemNotFound) {
            NSAlert *dialog = [NSAlert new];
            dialog.messageText = english ? @"Media API" : @"Medien-API";
            dialog.informativeText = english
                ? (configured ? @"OpenAI API key stored in macOS Keychain. Enter a new key to replace it." : @"Enter your OpenAI API key to store it in macOS Keychain.")
                : (configured ? @"OpenAI-API-Schlüssel im macOS-Schlüsselbund hinterlegt. Zum Ersetzen einen neuen Schlüssel eingeben." : @"OpenAI-API-Schlüssel im macOS-Schlüsselbund speichern.");
            NSSecureTextField *field = [[NSSecureTextField alloc] initWithFrame:NSMakeRect(0,0,340,26)];
            field.placeholderString = @"sk-…";
            field.accessibilityLabel = english ? @"OpenAI API key" : @"OpenAI-API-Schlüssel";
            [dialog addButtonWithTitle:english ? @"Save" : @"Speichern"];
            [dialog addButtonWithTitle:english ? @"Cancel" : @"Abbrechen"];
            if (configured) [dialog addButtonWithTitle:english ? @"Remove" : @"Entfernen"];
            TRKeyCheck *check = attachKeyCheck(dialog, field, english);
            NSModalResponse response = [dialog runModal];
            [check.task cancel];
            check.task = nil;
            NSData *key = response == NSAlertFirstButtonReturn ? [field.stringValue dataUsingEncoding:NSUTF8StringEncoding] : nil;
            field.stringValue = @"";
            if (response == NSAlertThirdButtonReturn && configured) {
                status = SecItemDelete((__bridge CFDictionaryRef)query);
            } else if (response == NSAlertFirstButtonReturn) {
                if (!valid_key(key)) {
                    status = errSecParam;
                } else if (configured) {
                    NSDictionary *changes = @{(__bridge id)kSecValueData:key};
                    status = SecItemUpdate((__bridge CFDictionaryRef)query, (__bridge CFDictionaryRef)changes);
                } else {
                    NSMutableDictionary *newItem = [query mutableCopy];
                    newItem[(__bridge id)kSecValueData] = key;
                    newItem[(__bridge id)kSecAttrAccessible] = (__bridge id)kSecAttrAccessibleWhenUnlockedThisDeviceOnly;
                    status = SecItemAdd((__bridge CFDictionaryRef)newItem, NULL);
                }
            } else return;
        }
        if (status != errSecSuccess) {
            NSAlert *error = [NSAlert new];
            error.messageText = english ? @"Could not update the OpenAI API key. Check the key and Keychain access." : @"OpenAI-API-Key konnte nicht geändert werden. Bitte Key und Schlüsselbundzugriff prüfen.";
            [error runModal];
        }
    }
}
