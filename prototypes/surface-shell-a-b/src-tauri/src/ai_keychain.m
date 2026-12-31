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
                : (configured ? @"OpenAI-API-Key im macOS-Schlüsselbund hinterlegt. Zum Ersetzen einen neuen Key eingeben." : @"OpenAI-API-Key im macOS-Schlüsselbund speichern.");
            NSSecureTextField *field = [[NSSecureTextField alloc] initWithFrame:NSMakeRect(0,0,340,26)];
            field.placeholderString = @"sk-…";
            field.accessibilityLabel = @"OpenAI API key";
            dialog.accessoryView = field;
            [dialog addButtonWithTitle:english ? @"Save" : @"Speichern"];
            [dialog addButtonWithTitle:english ? @"Cancel" : @"Abbrechen"];
            if (configured) [dialog addButtonWithTitle:english ? @"Remove" : @"Entfernen"];
            dialog.window.initialFirstResponder = field;
            NSModalResponse response = [dialog runModal];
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
